# Signed requests to Cloudflare R2 with plain curl (spec 0005, slices 4 and 5). Sourced by yzi-backup-postgres,
# yzi-health-postgres, restore-drill.sh and dump-probe.sh; not run on its own. Ubuntu 22.04's curl 7.81 signs
# with --aws-sigv4 but does not send x-amz-content-sha256, which R2 requires (checked 2026-11-27: 400 "Missing
# x-amz-content-sha256" without it, 200 with it), so the payload hash is set here. The key pair goes to curl as
# a config on stdin, never on its command line, so it does not show in `ps`.
#
#   r2_req METHOD BUCKET/KEY [OUTFILE] [INFILE] [HEADER...]   prints the HTTP status (000 when no answer);
#                                                              needs R2_ENDPOINT, R2_KEY, R2_SECRET
#   r2_head BUCKET/KEY HEADERFILE                             a real HEAD (curl -I; -X HEAD waits for a body);
#                                                              prints the status, writes the headers to the file
#   r2_header NAME HEADERFILE                                 one header's value, without CR or quotes
#   r2_conf_value NAME [FILE]                                 one NAME=value line from a config file
#   r2_load_conf FILE                                         sets R2_ENDPOINT, R2_BUCKET, R2_KEY, R2_SECRET from
#                                                              /etc/yzi/r2-dump.conf style lines; on failure
#                                                              returns 1 with the reason in R2_CONF_ERROR (call
#                                                              it directly, never in $(...), or nothing is set)
#
# The body is sent with --data-binary @file (curl signs that body's hash; never -T). A query string is signed as
# given, so pass it already in canonical order (names sorted, values encoded).

R2_EMPTY_SHA=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855

r2_req() {
  local method=$1 path=$2 out=${3:-/dev/null} in=${4:-} hash=$R2_EMPTY_SHA h
  local -a body=() extra=()
  if [ -n "$in" ]; then
    hash=$(sha256sum "$in" | cut -d' ' -f1)
    body=(--data-binary "@$in" -H "Content-Type: application/octet-stream")
  fi
  for h in "${@:5}"; do extra+=(-H "$h"); done
  local code
  code=$(printf 'user = "%s:%s"\n' "$R2_KEY" "$R2_SECRET" |
    curl -sS -m 120 -o "$out" -w '%{http_code}' -X "$method" "${body[@]}" "${extra[@]}" \
      -H "x-amz-content-sha256: $hash" --aws-sigv4 'aws:amz:auto:s3' -K - "https://$R2_ENDPOINT/$path") || true
  printf '%s' "${code:-000}"
}

r2_head() {
  local path=$1 out=$2 code
  code=$(printf 'user = "%s:%s"\n' "$R2_KEY" "$R2_SECRET" |
    curl -sS -m 60 -I -o "$out" -w '%{http_code}' \
      -H "x-amz-content-sha256: $R2_EMPTY_SHA" --aws-sigv4 'aws:amz:auto:s3' -K - "https://$R2_ENDPOINT/$path") || true
  printf '%s' "${code:-000}"
}

r2_header() {
  sed -n "s/^$1:[[:space:]]*//Ip" "$2" 2>/dev/null | head -1 | tr -d '\r"'
}

r2_conf_value() {
  sed -n "s/^$1=//p" "${2:-/etc/pgbackrest/pgbackrest.conf}" | head -1 | tr -d '\r'
}

r2_load_conf() {
  local f=$1 pair var
  R2_CONF_ERROR=""
  [ -r "$f" ] || { R2_CONF_ERROR="cannot read $f"; return 1; }
  R2_ENDPOINT=$(r2_conf_value endpoint "$f"); R2_BUCKET=$(r2_conf_value bucket "$f")
  R2_KEY=$(r2_conf_value key "$f"); R2_SECRET=$(r2_conf_value secret "$f")
  for pair in endpoint:R2_ENDPOINT bucket:R2_BUCKET key:R2_KEY secret:R2_SECRET; do
    var=${pair#*:}
    [ -n "${!var}" ] || { R2_CONF_ERROR="no ${pair%%:*}= in $f"; return 1; }
  done
}

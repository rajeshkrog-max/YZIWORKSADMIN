#!/usr/bin/env bash
# Makes the two R2 tokens for the locked daily dump (spec 0005, task 17; AC-8), each limited to the bucket
# yzi-pg-backup, through Cloudflare's API. Use it when the dashboard will not let you pick one bucket.
# Run it on YOUR computer, in your own terminal (Git Bash is fine), never through a chat:
#
#   bash ops/postgres/r2-bucket-tokens.sh
#
# Before: in the dashboard, Manage Account, Account API Tokens, Create Token, Custom token, permission
# Account / Account API Tokens / Edit, your account only, TTL ending today. That "bootstrap" token can only make
# tokens. This script asks for it (hidden), then creates two account owned tokens:
#
#   yzi-pg-backup upload (server)   Workers R2 Storage Bucket Item Write on yzi-pg-backup only  -> dump-setup.sh
#   yzi-pg-backup restore (owner)   Workers R2 Storage Bucket Item Read  on yzi-pg-backup only  -> password manager
#
# R2's S3 credentials come from a token: access key id = the token's id, secret = SHA-256 (hex) of its value
# (developers.cloudflare.com/r2/api/tokens). The token value itself is never printed. Each new pair is tested
# right away: a read of a missing key must answer 404 in yzi-pg-backup (the token works) and 403 in
# yzi-sera-storage (it reaches nothing else). Then delete the bootstrap token in the dashboard.
set -euo pipefail
umask 077
HERE=$(cd "$(dirname "$0")" && pwd)
BUCKET=yzi-pg-backup
OTHER=yzi-sera-storage
API=https://api.cloudflare.com/client/v4
for c in curl node sha256sum; do command -v "$c" >/dev/null || { echo "Needs $c."; exit 1; }; done
[ -t 0 ] || { echo "Run this in your own interactive terminal."; exit 1; }
# shellcheck source=r2.sh
. "$HERE/r2.sh"

DEF=$(sed -n 's/^R2_ACCOUNT_ID=//p' "$HERE/../../.env" 2>/dev/null | head -1 | tr -d "\"' \r" || true)
read -rp "Cloudflare account id${DEF:+ [Enter for ${DEF:0:6}..., from .env]}: " ACCOUNT
ACCOUNT=${ACCOUNT:-$DEF}
[[ "$ACCOUNT" =~ ^[0-9a-f]{32}$ ]] || { echo "That is not an account id (32 hex characters)."; exit 1; }
read -rsp "Bootstrap token (Account API Tokens: Edit), hidden: " BOOT; echo
[ -n "$BOOT" ] || exit 1

T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# Cloudflare API call; the bootstrap token reaches curl on stdin, never on its command line.
cf() {  # METHOD PATH [JSONFILE]  -> prints the HTTP status, response in $T/resp
  local -a body=() code
  [ -z "${3:-}" ] || body=(-H 'Content-Type: application/json' --data-binary "@$3")
  code=$(printf 'header = "Authorization: Bearer %s"\n' "$BOOT" |
    curl -sS -m 30 -o "$T/resp" -w '%{http_code}' -X "$1" "${body[@]}" -K - "$API$2") || true
  printf '%s' "${code:-000}"
}
errors() { node -e 'try { const r = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log((r.errors || []).map(e => `${e.code} ${e.message}`).join("; ") || "no error text") } catch { console.log("unreadable answer") }' < "$T/resp"; }

echo "== permission groups"
W=""; R=""; page=1
while [ -z "$W" ] || [ -z "$R" ]; do
  code=$(cf GET "/accounts/$ACCOUNT/tokens/permission_groups?page=$page&per_page=100")
  [ "$code" = 200 ] || { echo "  HTTP $code: $(errors)"; echo "  Is the bootstrap token's permission Account API Tokens: Edit, on this account?"; exit 1; }
  read -r w r more < <(node -e '
    const r = JSON.parse(require("fs").readFileSync(0, "utf8"))
    const id = (n) => ((r.result || []).find((g) => g.name === n) || {}).id || "-"
    const info = r.result_info || {}
    const more = info.total_pages ? info.page < info.total_pages : false
    console.log(id("Workers R2 Storage Bucket Item Write"), id("Workers R2 Storage Bucket Item Read"), more ? 1 : 0)' < "$T/resp")
  [ "$w" = - ] || W=$w; [ "$r" = - ] || R=$r
  { [ -n "$W" ] && [ -n "$R" ]; } || [ "$more" = 1 ] || { echo "  The R2 bucket item permission groups were not found."; exit 1; }
  page=$((page + 1))
done
echo "  Workers R2 Storage Bucket Item Write $W"
echo "  Workers R2 Storage Bucket Item Read  $R"

# make_token NAME GROUP_ID  -> prints "<access key id> <secret access key>"
make_token() {
  NAME=$1 GROUP=$2 RES="com.cloudflare.edge.r2.bucket.${ACCOUNT}_default_$BUCKET" node -e '
    const e = process.env
    process.stdout.write(JSON.stringify({ name: e.NAME,
      policies: [{ effect: "allow", resources: { [e.RES]: "*" }, permission_groups: [{ id: e.GROUP }] }] }))' > "$T/body"
  local code
  code=$(cf POST "/accounts/$ACCOUNT/tokens" "$T/body")
  [ "$code" = 200 ] || { echo "  creating \"$1\": HTTP $code: $(errors)" >&2; return 1; }
  node -e '
    const r = JSON.parse(require("fs").readFileSync(0, "utf8")).result
    const secret = require("crypto").createHash("sha256").update(r.value).digest("hex")
    console.log(r.id, secret)' < "$T/resp"
  : > "$T/resp"   # the answer held the token value
}

# R2 reads of a missing key: 404 in our bucket, 403 anywhere else. A new token can take a few seconds to work.
probe() {  # KEYID SECRET LABEL
  local own other i
  for i in 1 2 3 4 5 6; do
    own=$(R2_ENDPOINT=$ACCOUNT.r2.cloudflarestorage.com R2_KEY=$1 R2_SECRET=$2 r2_req GET "$BUCKET/token-probe-missing-$RANDOM")
    [ "$own" = 404 ] && break
    sleep 5
  done
  other=$(R2_ENDPOINT=$ACCOUNT.r2.cloudflarestorage.com R2_KEY=$1 R2_SECRET=$2 r2_req GET "$OTHER/token-probe-missing-$RANDOM")
  printf '  %-8s %s missing key: HTTP %s (expected 404)   %s missing key: HTTP %s (expected 403)\n' "$3" "$BUCKET" "$own" "$OTHER" "$other"
  [ "$own" = 404 ] && [ "$other" = 403 ]
}

echo "== creating the two tokens (account owned, bucket $BUCKET only)"
read -r UK US < <(make_token "yzi-pg-backup upload (server)" "$W")
read -r RK RS < <(make_token "yzi-pg-backup restore (owner)" "$R")
[ -n "${UK:-}" ] && [ -n "${RK:-}" ] || { echo "  Creating a token failed (see above). Nothing to save."; exit 1; }
unset BOOT

echo "== testing them against R2"
ok=yes
probe "$UK" "$US" upload || ok=no
probe "$RK" "$RS" restore || ok=no

cat <<OUT

== RESTORE token: save both lines in your password manager NOW (never on any server)
   access key id      $RK
   secret access key  $RS

== UPLOAD token: keep this window open and type these into dump-setup.sh (RUNBOOK step 3), then forget them
   access key id      $UK
   secret access key  $US

The secrets are shown only here. In the dashboard the tokens are listed as "yzi-pg-backup upload (server)" and
"yzi-pg-backup restore (owner)". Now delete the bootstrap token (Account API Tokens).
OUT
[ "$ok" = yes ] || echo "WARNING: a test above did not answer as expected. Do not use these tokens; tell Claude the HTTP codes (never the keys)."
read -rp "Press Enter once both are saved (the screen is cleared)." _
clear

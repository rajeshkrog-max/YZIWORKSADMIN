#!/usr/bin/env bash
# Proves the R2 behaviour the nightly locked dump relies on (spec 0005, slice 5 task 18; AC-5, AC-8), with the
# server's own upload token from /etc/yzi/r2-dump.conf. Run as root after dump-setup.sh:
#
#   ssh YZINEW 'bash /root/yzi-postgres/dump-probe.sh'
#
# 1. Token scope: a read of a missing key in yzi-sera-storage must answer 403, not 404 (404 would mean the token
#    reaches the résumé bucket). Never a put there: a wrongly scoped token would write into it.
# 2. The lock, on a probe object of its own under dumps/ (never on a real dump, so a missing lock can never cost
#    a night's backup): a create only put answers 200; a second create only put of the same key is refused (409
#    ObjectLockedByBucketPolicy under the lock, 412 without one); a
#    plain put (replace) and a delete are refused; the object still holds what was first written.
# 3. The newest real dump named in /var/lib/yzi/pg-dump.status is in R2 with the recorded size.
#
# The probe object stays (locked 14 days, deleted by the lifecycle rule after 35); restore-drill.sh --list marks
# it "not a dump". Prints evidence lines for docs/specs/0005-marketplace-data-store/verify.md and exits 1 when
# any answer is not the expected one.
set -euo pipefail
umask 077
HERE=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
# shellcheck source=r2.sh
. "$HERE/r2.sh"
r2_load_conf /etc/yzi/r2-dump.conf || { echo "$R2_CONF_ERROR"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
bad=0
check() {  # name, got, expected (a regex)
  local mark=ok
  [[ "$2" =~ ^($3)$ ]] || { mark=WRONG; bad=1; }
  printf '  %-5s %-58s HTTP %s (expected %s)\n' "$mark" "$1" "$2" "$3"
}

echo "== evidence (paste into verify.md), $(date -u +'%F %T') UTC, server upload token"
check "GET missing key in yzi-sera-storage" "$(r2_req GET "yzi-sera-storage/yzi-dump-probe-missing-$(openssl rand -hex 4)" "$T/body")" 403

PROBE="dumps/lock-probe-$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 4).txt"
printf 'lock probe, first write\n' > "$T/first"
printf 'lock probe, REPLACED\n' > "$T/second"
check "create only PUT $PROBE" "$(r2_req PUT "$R2_BUCKET/$PROBE" "$T/body" "$T/first" 'If-None-Match: *')" 200
check "second create only PUT, same key" "$(r2_req PUT "$R2_BUCKET/$PROBE" "$T/body" "$T/second" 'If-None-Match: *')" '409|412'   # 409 under the lock (seen 2026-11-28)
c=$(r2_req PUT "$R2_BUCKET/$PROBE" "$T/body" "$T/second")
check "plain PUT (replace), same key" "$c" '4[0-9][0-9]'
[ "$c" = 200 ] || echo "        answer: $(head -c 300 "$T/body" | tr -d '\n')"
c=$(r2_req DELETE "$R2_BUCKET/$PROBE" "$T/body")
check "DELETE, same key" "$c" '4[0-9][0-9]'
[[ "$c" =~ ^2 ]] || echo "        answer: $(head -c 300 "$T/body" | tr -d '\n')"
check "GET it back" "$(r2_req GET "$R2_BUCKET/$PROBE" "$T/back")" 200
if cmp -s "$T/first" "$T/back"; then echo "  ok    content unchanged since the first write"
else echo "  WRONG content changed"; bad=1; fi

read -r _ _ key bytes _ < <(grep -m1 '^ok ' /var/lib/yzi/pg-dump.status 2>/dev/null || echo "none - none none")
if [ "$key" = none ]; then
  echo "  --    no ok line in /var/lib/yzi/pg-dump.status yet: run a dump first (RUNBOOK.md)"
else
  check "HEAD newest dump $key" "$(r2_head "$R2_BUCKET/$key" "$T/head")" 200
  len=$(r2_header Content-Length "$T/head")
  [ "$len" = "$bytes" ] && echo "  ok    $len bytes, as recorded" || { echo "  WRONG $len bytes, status file says $bytes"; bad=1; }
fi
unset R2_KEY R2_SECRET
exit "$bad"

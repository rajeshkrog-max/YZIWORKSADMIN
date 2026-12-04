#!/usr/bin/env bash
# Restore drill from the locked daily dumps in R2 (spec 0005, slice 5 task 19; AC-6, AC-8). Run as root, in your
# own terminal, with the password manager open. It asks for the READ ONLY R2 token for yzi-pg-backup and, for a
# restore, the age private key (the single AGE-SECRET-KEY-1... line). Neither is ever read from the server.
#
#   ssh -t YZINEW 'bash /root/yzi-postgres/restore-drill.sh --list'
#   ssh -t YZINEW 'bash /root/yzi-postgres/restore-drill.sh --dump dumps/yzi_marketplace-<YYYYMMDD>T<HH>Z-<8 hex>.dump.age'
#
# --list    every object in dumps/ with its size and R2 upload time (LastModified, set by R2, so it cannot be
#           forged). After a break in, trust only a dump uploaded BEFORE the break in: the server holds the
#           public key, so an attacker can upload convincing fake dumps under new names.
# --dump    downloads that dump, decrypts it, test reads it, restores it with
#           pg_restore --no-owner --no-privileges --exit-on-error into a scratch cluster (port 5433, its own
#           socket folder), then compares the marker rows (table store_check) with the live database:
#             written before the start of the hour in the key  -> must be present
#             written after the dump's R2 upload time          -> must be absent
#             in between (the dump was running)                -> listed, not judged
#           With no live database (a rebuilt machine) or no store_check in the dump, it skips the comparison and
#           says so. It also says whether your private key matches the server's public key (a swapped public
#           key would make new dumps unreadable to you).
#
# The keys live only in a root only folder on tmpfs (/run/yzi-drill.*). The scratch cluster, the download and
# the key file are deleted when the drill ends, whatever happens. After a break in, run this only on a freshly
# rebuilt server (provision.sh first), never on the compromised one.
# Never run two drills at once: this cluster and the broken migration drill both use port 5433.
set -euo pipefail

MODE=""; KEY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --list) MODE=list; shift ;;
    --dump) MODE=dump; KEY=${2:-}; shift 2 ;;
    *) echo "Unknown option $1"; exit 1 ;;
  esac
done
[ -n "$MODE" ] || { echo "Give --list, or --dump <key> (a key from --list)."; exit 1; }
KEY_RE='^dumps/yzi_marketplace-([0-9]{8})T([0-9]{2})Z-[0-9a-f]{8}\.dump\.age$'
if [ "$MODE" = dump ]; then
  [[ "$KEY" =~ $KEY_RE ]] || { echo "--dump needs a key like dumps/yzi_marketplace-20261129T21Z-1a2b3c4d.dump.age"; exit 1; }
  KEY_DAY=${BASH_REMATCH[1]}; KEY_HOUR=${BASH_REMATCH[2]}
fi
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[ -t 0 ] || { echo "Typed credentials need an interactive terminal (ssh -t)."; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
[ -f "$HERE/r2.sh" ] || { echo "Needs r2.sh beside this script."; exit 1; }
# shellcheck source=r2.sh
. "$HERE/r2.sh"
for c in curl python3; do command -v "$c" >/dev/null || { echo "Needs $c."; exit 1; }; done
[ "$MODE" = list ] || command -v age >/dev/null || { echo "Needs age (apt-get install age)."; exit 1; }

BUCKET=yzi-pg-backup
CONF=/etc/yzi/r2-dump.conf
PUB=/etc/yzi/pg-dump.age.pub
BIN=/usr/lib/postgresql/18/bin
umask 077
RUN=$(mktemp -d /run/yzi-drill.XXXXXX)     # tmpfs: keys only
DIR=$(mktemp -d /var/tmp/yzi-drill.XXXXXX) # disk: download, decrypted dump, scratch cluster
cleanup() {
  [ -d "$DIR/data" ] && sudo -u postgres "$BIN/pg_ctl" -D "$DIR/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$RUN" "$DIR"
}
trap cleanup EXIT

# The endpoint is not secret: from the server's dump config when there is one, else typed (a rebuilt machine).
R2_ENDPOINT=""
[ -r "$CONF" ] && R2_ENDPOINT=$(r2_conf_value endpoint "$CONF")
if [ -z "$R2_ENDPOINT" ]; then
  read -rp "R2 account id (32 hex characters before .r2.cloudflarestorage.com, not secret): " ACCOUNT
  [[ "$ACCOUNT" =~ ^[0-9a-f]{32}$ ]] || { echo "That is not an R2 account id."; exit 1; }
  R2_ENDPOINT=$ACCOUNT.r2.cloudflarestorage.com
fi
echo "R2 endpoint ${R2_ENDPOINT:0:6}..., bucket $BUCKET"
read -rsp "READ ONLY access key id for $BUCKET (hidden): " R2_KEY; echo
read -rsp "READ ONLY secret access key (hidden): " R2_SECRET; echo
[ -n "$R2_KEY" ] && [ -n "$R2_SECRET" ] || { echo "Both values are needed."; exit 1; }

# ListObjectsV2 on dumps/, every page. The query is sent already in canonical order (names sorted, values
# encoded), because curl 7.81 signs it as given. Writes "key|size|LastModified" lines to the file in $1.
list_dumps() {
  local rows=$1 token="" q code
  : > "$rows"
  while :; do
    q="list-type=2&prefix=dumps%2F"
    [ -z "$token" ] || q="continuation-token=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="-_.~"))' "$token")&$q"
    code=$(r2_req GET "$BUCKET?$q" "$DIR/list.xml")
    [ "$code" = 200 ] || { echo "Listing $BUCKET failed (HTTP $code)."; return 1; }
    token=$(python3 - "$DIR/list.xml" "$rows" <<'PY'
import sys, xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
name = lambda e: e.tag.rsplit("}", 1)[-1]
def child(e, n):
    for c in e:
        if name(c) == n:
            return c.text or ""
    return ""
with open(sys.argv[2], "a") as out:
    for e in root:
        if name(e) == "Contents":
            out.write(f"{child(e, 'Key')}|{child(e, 'Size')}|{child(e, 'LastModified')}\n")
print(child(root, "NextContinuationToken") if child(root, "IsTruncated") == "true" else "")
PY
    )
    [ -n "$token" ] || break
  done
}

if [ "$MODE" = list ]; then
  echo "== objects in $BUCKET/dumps/ (upload time is R2's LastModified, UTC)"
  list_dumps "$DIR/rows" || exit 1
  python3 - "$DIR/rows" "$KEY_RE" <<'PY'
import re, sys, time
from datetime import datetime
rows = [l.rstrip("\n").split("|") for l in open(sys.argv[1]) if l.count("|") == 2]
dump = re.compile(sys.argv[2])
if not rows:
    print("  (none yet)")
for key, size, lm in sorted(rows):
    at = datetime.fromisoformat(lm.replace("Z", "+00:00"))
    days = (time.time() - at.timestamp()) / 86400
    note = "" if dump.match(key) else "  (not a dump: ignored by --dump)"
    print(f"  {key:62} {int(size):>12,} bytes  uploaded {at:%Y-%m-%d %H:%M:%S}  ({days:.1f} days ago){note}")
PY
  echo
  echo "Dumps under 14 days old are locked (the server cannot delete or replace them); R2 deletes them after 35."
  exit 0
fi

read -rsp "age private key, the AGE-SECRET-KEY-1... line (hidden): " AK; echo
[[ "$AK" =~ ^AGE-SECRET-KEY-1[0-9A-Z]+$ ]] || { echo "That is not an age private key."; exit 1; }
printf '%s\n' "$AK" > "$RUN/key"; unset AK
KEY_MATCH="no public key on this server to compare"
if [ -s "$PUB" ]; then
  if [ "$(age-keygen -y "$RUN/key")" = "$(tr -d '\r\n ' < "$PUB")" ]; then KEY_MATCH="matches the server's $PUB"
  else KEY_MATCH="DOES NOT MATCH the server's $PUB (new dumps are encrypted to a key you do not hold)"; fi
fi

# From here on nothing needs the terminal: closing it (or a dropped ssh) must not stop the drill halfway, and
# the evidence must survive. Ignore hangups and copy all output to a root only log.
LOG=/root/yzi-restore-drill-$(date -u +%Y%m%d-%H%M%S).log
install -m 600 /dev/null "$LOG"
trap '' HUP
exec > >(tee --output-error=warn -a "$LOG") 2>&1
echo "== output also in $LOG (safe to close the terminal now)"
echo "== private key: $KEY_MATCH"

echo "== download $KEY"
code=$(r2_head "$BUCKET/$KEY" "$DIR/head")
[ "$code" = 200 ] || { echo "  HEAD answered HTTP $code"; exit 1; }
LEN=$(r2_header Content-Length "$DIR/head"); LM=$(r2_header Last-Modified "$DIR/head")
UPLOADED=$(date -u -d "$LM" +%s)
code=$(r2_req GET "$BUCKET/$KEY" "$DIR/dump.age")
unset R2_KEY R2_SECRET
[ "$code" = 200 ] || { echo "  GET answered HTTP $code"; exit 1; }
GOT=$(wc -c < "$DIR/dump.age" | tr -d ' ')
[ "$GOT" = "$LEN" ] || { echo "  downloaded $GOT bytes, R2 says $LEN"; exit 1; }
echo "  $LEN bytes, uploaded $(date -u -d "@$UPLOADED" +'%F %T') UTC"

echo "== decrypt and test read"
age -d -i "$RUN/key" -o "$DIR/yzi_marketplace.dump" "$DIR/dump.age"
rm -f "$RUN/key" "$DIR/dump.age"
pg_restore --list "$DIR/yzi_marketplace.dump" > "$DIR/toc"
ENTRIES=$(grep -vc '^;' "$DIR/toc" || true)
echo "  pg_restore --list: $ENTRIES entries"

echo "== scratch cluster (port 5433, own socket folder) and restore"
DATA=$DIR/data; SOCK=$DIR/sock
mkdir -p "$SOCK"; chown -R postgres:postgres "$DIR"; chmod 700 "$DIR"
sudo -u postgres "$BIN/initdb" -D "$DATA" -U postgres -A peer --encoding=UTF8 --locale=C.UTF-8 >/dev/null
cat > "$DATA/postgresql.conf" <<CONF
port = 5433
listen_addresses = ''
unix_socket_directories = '$SOCK'
archive_mode = off
shared_buffers = 128MB
max_connections = 20
timezone = 'UTC'
logging_collector = off
CONF
chown postgres:postgres "$DATA/postgresql.conf"
sudo -u postgres "$BIN/pg_ctl" -D "$DATA" -l "$DIR/postgres.log" -w -t 120 start >/dev/null
Q() { sudo -u postgres psql -X -h "$SOCK" -p 5433 -tA "$@"; }
Q -d postgres -c "CREATE DATABASE yzi_marketplace" >/dev/null
sudo -u postgres pg_restore --no-owner --no-privileges --exit-on-error -h "$SOCK" -p 5433 -d yzi_marketplace \
  < "$DIR/yzi_marketplace.dump"
echo "  restored with pg_restore --no-owner --no-privileges --exit-on-error"

echo "== marker rows"
ok=yes; present=0; absent=0; unjudged=0; MARKER_NOTE=""
HOUR_START=$(date -u -d "${KEY_DAY:0:4}-${KEY_DAY:4:2}-${KEY_DAY:6:2} $KEY_HOUR:00:00" +%s)
# R2's Last-Modified is whole seconds; a row is "after the upload" only from the next second on.
AFTER=$((UPLOADED + 1))
if [ "$(Q -d yzi_marketplace -c "SELECT to_regclass('public.store_check') IS NOT NULL")" != t ]; then
  MARKER_NOTE="marker comparison skipped: the dump has no store_check table"
elif [ "$(sudo -u postgres psql -X -d yzi_marketplace -tAc "SELECT to_regclass('public.store_check') IS NOT NULL" 2>/dev/null)" != t ]; then
  MARKER_NOTE="marker comparison skipped: no live database on this machine; the restored store_check holds $(Q -d yzi_marketplace -c 'SELECT count(*) FROM store_check') row(s)"
fi
if [ -n "$MARKER_NOTE" ]; then
  echo "  $MARKER_NOTE"
else
  DRILL=$(Q -d yzi_marketplace -c "SELECT id FROM store_check")
  LIVE=$(sudo -u postgres psql -X -d yzi_marketplace -tA -F'|' -c "SELECT id, floor(extract(epoch FROM created_at))::bigint, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'), note FROM store_check ORDER BY created_at")
  while IFS='|' read -r id at shown note; do
    [ -n "$id" ] || continue
    if grep -qx "$id" <<<"$DRILL"; then got=present; present=$((present + 1)); else got=absent; absent=$((absent + 1)); fi
    if [ "$at" -lt "$HOUR_START" ]; then want=present
    elif [ "$at" -ge "$AFTER" ]; then want=absent
    else want="not judged"; unjudged=$((unjudged + 1)); fi
    if [ "$want" = "not judged" ] || [ "$got" = "$want" ]; then mark=ok; else mark=WRONG; ok=no; fi
    printf '  %-5s %s %s UTC  %-7s (expected %s)  %s\n' "$mark" "$id" "$shown" "$got" "$want" "$note"
  done <<<"$LIVE"
fi
ROWS=$(Q -d yzi_marketplace -c "SELECT count(*) FROM store_check" 2>/dev/null || echo "no")

echo
echo "== evidence (paste into verify.md)"
echo "- Dump drill $(date -u +'%F %T') UTC: \`restore-drill.sh --dump $KEY\`, read only token and age private key typed in from the password manager."
echo "  $LEN bytes, uploaded $(date -u -d "@$UPLOADED" +'%F %T') UTC; decrypted; pg_restore --list $ENTRIES entries; restored into a scratch cluster (port 5433) with --no-owner --no-privileges --exit-on-error; store_check $ROWS row(s)."
if [ -n "$MARKER_NOTE" ]; then
  echo "  $MARKER_NOTE"
else
  echo "  markers present $present, absent $absent, not judged $unjudged; result $([ "$ok" = yes ] && echo MATCHES || echo 'DOES NOT MATCH')"
fi
echo "  private key $KEY_MATCH"
[ "$ok" = yes ] || exit 1

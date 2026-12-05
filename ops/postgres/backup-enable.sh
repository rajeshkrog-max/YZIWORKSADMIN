#!/usr/bin/env bash
# Turns on continuous backup to R2 (spec 0005, slice 3 task 8). Run as root after pgbackrest-setup.sh.
# Idempotent: a second run skips what is already done.
#
#   ssh YZINEW 'bash /root/yzi-postgres/backup-enable.sh'
#
#   1. stanza-create (the repository layout for this cluster in R2)
#   2. installs conf.d/yzi.conf, whose archive_command is pgBackRest, and reloads Postgres (no restart)
#   3. pgbackrest check: forces a WAL switch and proves it reached R2
#   4. a first full backup, if R2 has none yet
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
CONF=/etc/postgresql/18/main/conf.d/yzi.conf
PGB=(sudo -u postgres pgbackrest --stanza=yzi)

[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[ -f /etc/pgbackrest/pgbackrest.conf ] || { echo "Run pgbackrest-setup.sh first (it writes /etc/pgbackrest/pgbackrest.conf)."; exit 1; }
grep -q "^archive_command = 'pgbackrest --stanza=yzi archive-push %p'" "$HERE/conf.d/yzi.conf" ||
  { echo "conf.d/yzi.conf beside this script does not archive through pgBackRest."; exit 1; }

echo "== 1/4 stanza"
"${PGB[@]}" --log-level-console=warn stanza-create
echo "  stanza yzi ready"

echo "== 2/4 archive_command"
install -m 644 -o postgres -g postgres "$HERE/conf.d/yzi.conf" "$CONF"
pg_ctlcluster 18 main reload
sleep 1
sudo -u postgres psql -X -tAc "SELECT '  archive_command = ' || current_setting('archive_command')"

echo "== 3/4 check (a WAL switch must reach R2)"
"${PGB[@]}" --log-level-console=warn check
sudo -u postgres psql -X -tAc "SELECT '  last archived ' || last_archived_wal || ' at ' || last_archived_time || ', failures ' || failed_count FROM pg_stat_archiver"

echo "== 4/4 first full backup"
count=$("${PGB[@]}" --output=json info | python3 -c 'import json,sys; d=json.load(sys.stdin); print(len(d[0].get("backup", [])) if d else 0)')
if [ "$count" = 0 ]; then
  "${PGB[@]}" --type=full --log-level-console=info backup 2>&1 | grep -E "backup command (begin|end)|new backup label|full backup size|completed successfully|ERROR" | sed 's/^/  /'
else
  echo "  R2 already holds $count backup(s), skipped"
fi
"${PGB[@]}" info | sed 's/^/  /'

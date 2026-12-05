#!/usr/bin/env bash
# Wires the marketplace database into the server's routine (spec 0005, slice 3 task 9, slice 5 tasks 18 and 20).
# Run as root after dump-setup.sh. Idempotent: lines it adds carry the marker "# yzi-postgres" and are never
# added twice.
#
#   ssh YZINEW 'bash /root/yzi-postgres/install-backups.sh'
#
#   - the age package, and /etc/yzi (the dump's public key and upload config live there, see dump-setup.sh)
#   - /usr/local/sbin/yzi-backup-postgres and yzi-health-postgres, /usr/local/lib/yzi/r2.sh (sources here)
#   - one line in yzi-backup (nightly dump, encrypted and uploaded locked, AC-5, AC-7) and one in yzi-health
#     (AC-12); originals kept once as *.bak-pre-postgres
#   - pgbackrest-full.timer and pgbackrest-diff.timer, still, until task 21 retires pgBackRest (strangler:
#     they keep running until a restore from an uploaded dump has passed)
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
SBIN=/usr/local/sbin
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }

echo "== age and /etc/yzi"
command -v age >/dev/null || DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y -q age >/dev/null   # never a dialog
install -d -m 755 -o root -g root /etc/yzi /var/lib/yzi
[ -s /etc/yzi/pg-dump.age.pub ] && [ -s /etc/yzi/r2-dump.conf ] ||
  echo "  WARNING: /etc/yzi/pg-dump.age.pub or r2-dump.conf is missing: run dump-setup.sh, or every nightly run fails"

echo "== helpers"
install -m 750 -o root -g root "$HERE/yzi-backup-postgres" "$SBIN/yzi-backup-postgres"
install -m 750 -o root -g root "$HERE/yzi-health-postgres" "$SBIN/yzi-health-postgres"
install -d -m 755 /usr/local/lib/yzi
install -m 644 -o root -g root "$HERE/r2.sh" /usr/local/lib/yzi/r2.sh   # signed R2 requests (dump upload, health HEAD)

echo "== yzi-backup and yzi-health"
for f in yzi-backup yzi-health; do [ -f "$SBIN/$f.bak-pre-postgres" ] || cp -p "$SBIN/$f" "$SBIN/$f.bak-pre-postgres"; done
python3 - "$SBIN/yzi-backup" "$SBIN/yzi-health" <<'PY'
import sys
backup, health = sys.argv[1], sys.argv[2]

def patch(path, anchor, line, before):
    text = open(path).read()
    if "# yzi-postgres" in line and line.strip() in text:
        print(f"  {path}: already has its line"); return text
    lines = text.split("\n")
    hits = [i for i, l in enumerate(lines) if l.startswith(anchor)]
    if len(hits) != 1:
        sys.exit(f"  {path}: expected one line starting with {anchor!r}, found {len(hits)}; nothing changed")
    i = hits[0] if before else hits[0] + 1
    lines.insert(i, line)
    open(path, "w").write("\n".join(lines))
    print(f"  {path}: line added")

# Nightly dump right after the MariaDB dumps; a failure is remembered, the rest of the run still happens.
patch(backup, "done",
      '/usr/local/sbin/yzi-backup-postgres "$OUT" || pgfail=1   # yzi-postgres (spec 0005)', before=False)
# After the "ok" status: a failed dump turns the run into "fail", so yzi-health warns.
patch(backup, 'echo "ok $(date +%s) $TS" > "$S/backup.status"',
      '[ -z "${pgfail:-}" ] || { echo "fail $(date +%s) $TS postgres-dump" > "$S/backup.status"; echo "postgres dump failed"; exit 1; }   # yzi-postgres',
      before=False)
# Postgres and backup warnings, before the status file is written.
patch(health, '{ echo "checked',
      "while IFS='|' read -r k m; do [ -n \"$k\" ] && note \"$k\" \"$m\"; done < <(/usr/local/sbin/yzi-health-postgres 2>/dev/null)   # yzi-postgres (spec 0005)",
      before=True)
PY
bash -n "$SBIN/yzi-backup" && bash -n "$SBIN/yzi-health" && echo "  both still parse"

echo "== timers (pgBackRest until task 21)"
install -m 644 "$HERE"/systemd/pgbackrest-*.service "$HERE"/systemd/pgbackrest-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pgbackrest-full.timer pgbackrest-diff.timer >/dev/null 2>&1
systemctl list-timers --no-pager | grep -E "NEXT|pgbackrest|yzi-backup" | sed 's/^/  /'

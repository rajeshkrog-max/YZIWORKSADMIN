#!/usr/bin/env bash
# Provisions PostgreSQL 18 for the marketplace on BigRock (spec 0005, slice 2 task 5). Idempotent: safe
# to run again after editing conf.d/yzi.conf, pg_hba.conf or pg_ident.conf here in the repo.
#
#   tar -C ops/postgres -cf - . | ssh YZINEW 'mkdir -p /root/yzi-postgres && tar -C /root/yzi-postgres --no-same-owner -xf - && bash /root/yzi-postgres/provision.sh'
#   (not scp -r: once /root/yzi-postgres exists it copies into /root/yzi-postgres/postgres instead)
#
# What it does, in order:
#   1. PGDG apt repo; postgresql-18, pgvector, PostGIS 3, pgbackrest, acl
#   2. conf.d/yzi.conf, pg_hba.conf, pg_ident.conf (originals kept once as *.orig)
#   3. OS user yzimigrate (no shell, no home) for `prisma migrate deploy`, with ACLs: traverse only on
#      /home/yzi, read on the app folder. Not in group yzi: that group can read /home/yzi/backups
#      (old .env copies) and other apps' data. server/data is closed to others.
#   4. Restart Postgres only when a setting needs it, else reload
#   5. Roles yzi_owner and yzi_app, database yzi_marketplace owned by yzi_owner, default privileges,
#      the seven extensions
#   6. MARKETPLACE_DATABASE_URL in the backend .env (not a secret: socket, no password)
#   7. Prints what a check needs (version, listen, extensions, log settings)
# It never restarts yzi-backend.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
PGV=18
CONF=/etc/postgresql/$PGV/main
APP=/home/yzi/yzi-backend
DB=yzi_marketplace
APP_URL="postgresql://yzi_app@localhost/$DB?host=/var/run/postgresql"

[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
say() { echo "== $*"; }

say "1/7 packages"
export DEBIAN_FRONTEND=noninteractive
if ! ls /etc/apt/sources.list.d/ | grep -q '^pgdg'; then
  apt-get update -q
  apt-get install -y -q postgresql-common ca-certificates
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
fi
apt-get install -y -q "postgresql-$PGV" "postgresql-$PGV-pgvector" "postgresql-$PGV-postgis-3" pgbackrest acl
[ -d "$CONF" ] || pg_createcluster "$PGV" main
grep -q "^include_dir = 'conf.d'" "$CONF/postgresql.conf" || { echo "postgresql.conf does not include conf.d"; exit 1; }

say "2/7 configuration"
for f in pg_hba.conf pg_ident.conf; do
  [ -f "$CONF/$f.orig" ] || cp -p "$CONF/$f" "$CONF/$f.orig"
  install -m 640 -o postgres -g postgres "$HERE/$f" "$CONF/$f"
done
install -m 644 -o postgres -g postgres "$HERE/conf.d/yzi.conf" "$CONF/conf.d/yzi.conf"

say "3/7 OS user yzimigrate and folder access"
id yzimigrate >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin yzimigrate
setfacl -m u:yzimigrate:--x /home/yzi          # pass through, cannot list
setfacl -m u:yzimigrate:r-x "$APP"             # read the app (node_modules, prisma/, config)
chmod o-rwx "$APP/server/data"                 # candidate data: never readable by yzimigrate
[ "$(stat -c %a "$APP/.env")" = 600 ] || { echo "$APP/.env must be mode 600"; exit 1; }
# Passing through /home/yzi would also reach every sibling whose "others" bits are open (other apps' data,
# backups). A named user entry beats "others", so deny yzimigrate on each one explicitly. Run again after
# adding a folder to /home/yzi.
for entry in /home/yzi/* /home/yzi/.[!.]*; do
  [ -e "$entry" ] && [ "$entry" != "$APP" ] && setfacl -m u:yzimigrate:--- "$entry"
done

say "4/7 start or reload PostgreSQL"
systemctl enable --now postgresql >/dev/null
pg_ctlcluster "$PGV" main start 2>/dev/null || true
pg_ctlcluster "$PGV" main reload
sleep 1
PENDING=$(sudo -u postgres psql -XtAc "SELECT count(*) FROM pg_settings WHERE pending_restart")
if [ "$PENDING" != 0 ]; then
  echo "  $PENDING setting(s) need a restart, restarting PostgreSQL (the marketplace has no live users yet)"
  pg_ctlcluster "$PGV" main restart
fi

say "5/7 roles, database, privileges, extensions"
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_owner') THEN CREATE ROLE yzi_owner LOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_app') THEN CREATE ROLE yzi_app LOGIN; END IF;
END \$\$;
SELECT 'CREATE DATABASE $DB OWNER yzi_owner' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DB')\gexec
REVOKE ALL ON DATABASE $DB FROM PUBLIC;
GRANT CONNECT ON DATABASE $DB TO yzi_app;
\c $DB
ALTER SCHEMA public OWNER TO yzi_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO yzi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO yzi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO yzi_app;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL
# After the first migration, the app must not read or change migration history (spec 0005, Access).
sudo -u postgres psql -X -d "$DB" -v ON_ERROR_STOP=1 -q -c \
  "DO \$\$ BEGIN IF to_regclass('public._prisma_migrations') IS NOT NULL THEN REVOKE ALL ON TABLE _prisma_migrations FROM yzi_app; END IF; END \$\$;"

say "6/7 backend .env"
if ! grep -q '^MARKETPLACE_DATABASE_URL=' "$APP/.env"; then
  printf 'MARKETPLACE_DATABASE_URL=%s\n' "$APP_URL" >> "$APP/.env"
  echo "  added MARKETPLACE_DATABASE_URL (the backend reads it at its next restart)"
fi

say "7/7 check"
sudo -u postgres psql -X -d "$DB" -tA <<'SQL'
SELECT 'version            ' || current_setting('server_version');
SELECT 'listen_addresses   [' || current_setting('listen_addresses') || ']';
SELECT 'extensions         ' || string_agg(extname, ' ' ORDER BY extname) FROM pg_extension WHERE extname <> 'plpgsql';
SELECT 'log settings       ' || current_setting('log_parameter_max_length') || ' ' || current_setting('log_parameter_max_length_on_error') || ' ' || current_setting('log_error_verbosity');
SELECT 'archive            ' || current_setting('archive_mode') || ' ' || current_setting('archive_command');
SELECT 'database owner     ' || pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database();
SQL
echo "tcp listeners      $(ss -ltnp | grep -c postgres || true)"
sudo -u yzi psql -X "$APP_URL" -tAc "SELECT 'yzi connects as    ' || current_user"
echo "Done."

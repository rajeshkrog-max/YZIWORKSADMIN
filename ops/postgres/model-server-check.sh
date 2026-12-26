#!/usr/bin/env bash
# Spec 0006, AC-18: run ops/postgres/model-server-check.mjs on the server in a throwaway schema.
# Run as root on the server, after copying both files to /tmp:
#
#   scp ops/postgres/model-server-check.mjs ops/postgres/model-server-check.sh YZINEW:/tmp/
#   ssh YZINEW 'bash /tmp/model-server-check.sh'
#
# 1. As yzi_owner (OS user yzimigrate): create schema check_0006, give yzi_app the same rights it has on
#    public, and apply every migration there. 2. As yzi_app (OS user yzi): run the checks.
# 3. Always drop the schema again. The live tables in public are never touched.
set -euo pipefail

APP=/home/yzi/yzi-backend
SCHEMA=check_0006
OWNER_URL="postgresql://yzi_owner@localhost/yzi_marketplace?host=/var/run/postgresql"
as_owner() { sudo -u yzimigrate env HOME=/tmp psql -X -q -v ON_ERROR_STOP=1 "$OWNER_URL" "$@"; }

cleanup() { as_owner -c "DROP SCHEMA IF EXISTS $SCHEMA CASCADE" >/dev/null && echo "schema $SCHEMA dropped"; }
trap cleanup EXIT

as_owner -c "DROP SCHEMA IF EXISTS $SCHEMA CASCADE" >/dev/null
{
  echo "CREATE SCHEMA $SCHEMA;"
  echo "GRANT USAGE ON SCHEMA $SCHEMA TO yzi_app;"
  echo "ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA $SCHEMA GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO yzi_app;"
  echo "ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA $SCHEMA GRANT USAGE, SELECT ON SEQUENCES TO yzi_app;"
  echo "SET search_path = $SCHEMA, public;"
  for f in $(ls -d "$APP"/prisma/migrations/*/ | sort); do cat "$f/migration.sql"; echo; done
} | as_owner >/dev/null
echo "schema $SCHEMA created and migrated"

cp /tmp/model-server-check.mjs /tmp/model-server-check.run.mjs
chmod 644 /tmp/model-server-check.run.mjs
cd /tmp
sudo -u yzi env $(grep -E '^MARKETPLACE_DATABASE_URL=' "$APP/.env") /opt/node/bin/node /tmp/model-server-check.run.mjs --app "$APP" --schema "$SCHEMA"

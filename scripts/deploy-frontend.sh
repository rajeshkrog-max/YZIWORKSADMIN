#!/usr/bin/env bash
# Ships the built frontend (dist/) to the VPS, sending only the files whose content changed.
# A normal deploy sends a few hundred KB instead of the whole 15+ MB, so it takes about a minute even on a slow uplink.
#
#   bash scripts/deploy-frontend.sh             # build, upload what changed, verify checksums
#   bash scripts/deploy-frontend.sh --dry-run   # build and list what would be uploaded, change nothing
#   SKIP_BUILD=1 bash scripts/deploy-frontend.sh   # use the dist/ that is already built
#
# How it stays safe on the live site:
#  - the server's checksums are compared with dist/ (sha256), so unchanged files are never sent;
#  - files arrive in a staging folder next to the web root and are then moved in with `mv` (an atomic rename),
#    so nobody is ever served a half written file, hashed assets first, index.html last;
#  - the previous index.html is kept as index.html.prev-<stamp> (the last 5 stay);
#  - afterwards the server's checksums are compared again, and the script fails if anything differs.
# Deploy the backend first when both changed (scripts/deploy-yzivps.sh does, and calls this one for --frontend).
set -euo pipefail

HOST=${DEPLOY_HOST:-YZINEW}
SITE=${SITE:-https://yziworks.com}
STAMP=${STAMP:-$(date +%Y%m%d-%H%M)}
WEBROOT=/var/www/yziworks.com/public
STAGE=/var/www/yziworks.com/.incoming-$STAMP
DRY=no
[ "${1:-}" = "--dry-run" ] && DRY=yes
cd "$(dirname "$0")/.."

if [ "${SKIP_BUILD:-}" != "1" ]; then
  echo "building the frontend"
  npm run build --silent
fi
[ -f dist/index.html ] || { echo "dist/index.html is missing, nothing to deploy"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
remote_manifest() {
  ssh "$HOST" "cd $WEBROOT && find . -type f ! -name 'index.html.prev-*' -print0 | xargs -0 -r sha256sum" > "$1"
}

echo "comparing with the server"
remote_manifest "$WORK/remote.txt"
node scripts/dist-diff.mjs changed dist "$WORK/remote.txt" > "$WORK/changed.txt"
COUNT=$(wc -l < "$WORK/changed.txt" | tr -d ' ')
if [ "$COUNT" = "0" ]; then echo "the server already has every file, nothing to upload"; exit 0; fi
BYTES=$(while IFS= read -r f; do wc -c < "dist/$f"; done < "$WORK/changed.txt" | awk '{s+=$1} END {print s+0}')
echo "$COUNT file(s) to upload, $((BYTES / 1024)) KB:"
sed 's/^/  /' "$WORK/changed.txt" | head -40
[ "$COUNT" -gt 40 ] && echo "  ... and $((COUNT - 40)) more"
[ "$DRY" = "yes" ] && { echo "dry run: nothing was uploaded"; exit 0; }

ssh "$HOST" "rm -rf $STAGE && mkdir -p $STAGE"
tar --force-local -C dist -czf - -T "$WORK/changed.txt" | ssh "$HOST" "tar xzf - --no-same-owner -C $STAGE"

# Move into place: hashed assets and other files first, index.html last (each mv is an atomic rename).
ssh "$HOST" 'bash -s' <<REMOTE
set -e
W=$WEBROOT; S=$STAGE
cd "\$S"
chmod -R a+rX .
cp -p "\$W/index.html" "\$W/index.html.prev-$STAMP" 2>/dev/null || true
find . -type f ! -name index.html -print0 | while IFS= read -r -d '' f; do
  mkdir -p "\$W/\$(dirname "\$f")"
  mv -f "\$f" "\$W/\$f"
done
[ -f index.html ] && mv -f index.html "\$W/index.html"
cd /; rm -rf "\$S"
ls -1t "\$W"/index.html.prev-* 2>/dev/null | tail -n +6 | xargs -r rm -f
REMOTE

echo "verifying checksums on the server"
remote_manifest "$WORK/after.txt"
node scripts/dist-diff.mjs changed dist "$WORK/after.txt" > "$WORK/left.txt"
if [ -s "$WORK/left.txt" ]; then echo "FAILED: these files differ on the server after the upload:"; cat "$WORK/left.txt"; exit 1; fi
echo "frontend deployed: $COUNT file(s), checksums match"

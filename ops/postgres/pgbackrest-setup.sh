#!/usr/bin/env bash
# Writes /etc/pgbackrest/pgbackrest.conf from prompts (spec 0005, slice 3 task 8). The owner runs this in their
# own terminal, so the R2 token and the passphrase never pass through a chat, a log or a command line:
#
#   ssh -t YZINEW 'bash /root/yzi-postgres/pgbackrest-setup.sh'
#
# It asks for the R2 access key id and secret (the token scoped to bucket yzi-pg-backup) and either takes your
# passphrase or makes a strong one and shows it ONCE for your password manager. It does not start backups:
# backup-enable.sh does that next. Running it again replaces the file (same passphrase needed for old backups).
set -euo pipefail
umask 077

APP_ENV=/home/yzi/yzi-backend/.env
CONF_DIR=/etc/pgbackrest
CONF=$CONF_DIR/pgbackrest.conf
HERE=$(cd "$(dirname "$0")" && pwd)

[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[ -t 0 ] || { echo "Run this in an interactive terminal: ssh -t YZINEW 'bash /root/yzi-postgres/pgbackrest-setup.sh'"; exit 1; }

ACCOUNT=$(grep -E '^R2_ACCOUNT_ID=' "$APP_ENV" | head -1 | cut -d= -f2- | tr -d '"'"'"' \r')
[ -n "$ACCOUNT" ] || { echo "R2_ACCOUNT_ID is not in $APP_ENV."; exit 1; }
echo "R2 account (from the backend .env): ${ACCOUNT:0:6}..."
echo "Bucket: yzi-pg-backup. Use the token you made for this bucket only (Object Read & Write)."
echo

read -rp  "R2 access key id: " KEY
read -rsp "R2 secret access key (hidden): " SECRET; echo
[ -n "$KEY" ] && [ -n "$SECRET" ] || { echo "Both values are needed."; exit 1; }

echo
read -rp "Passphrase: press Enter to make a new one, or type p to paste your own: " choice
if [ "$choice" = "p" ]; then
  read -rsp "Passphrase (hidden): " PASS; echo
  read -rsp "Same passphrase again: " PASS2; echo
  [ "$PASS" = "$PASS2" ] || { echo "They differ."; exit 1; }
else
  PASS=$(openssl rand -base64 48 | tr -d '\n')
  echo
  echo "Your new backup passphrase (shown once, copy it into your password manager now):"
  echo
  echo "    $PASS"
  echo
fi
[ "${#PASS}" -ge 20 ] || { echo "Use at least 20 characters."; exit 1; }

read -rp "Are the access key id, secret and passphrase saved in your password manager? Type yes: " saved
[ "$saved" = "yes" ] || { echo "Nothing written. Save them first, then run this again."; exit 1; }

mkdir -p "$CONF_DIR" /var/spool/pgbackrest /var/log/pgbackrest
# umask 077 above would leave the folder root only; postgres must pass through it to read the file.
chown root:postgres "$CONF_DIR"; chmod 750 "$CONF_DIR"
chown postgres:postgres /var/spool/pgbackrest /var/log/pgbackrest
chmod 750 /var/spool/pgbackrest /var/log/pgbackrest
# The package's default /etc/pgbackrest.conf would confuse anyone reading the box; keep it aside once.
[ -f /etc/pgbackrest.conf ] && mv /etc/pgbackrest.conf /etc/pgbackrest.conf.package-default

TMP=$(mktemp "$CONF_DIR/.pgbackrest.conf.XXXXXX")
sed -e "s|<R2_ACCOUNT_ID>|$ACCOUNT|" \
    -e '/^# This copy has NO secrets/,/^# (marked <secret>)/d' \
    "$HERE/pgbackrest.conf.example" |
  K="$KEY" S="$SECRET" P="$PASS" awk '   # ENVIRON, not -v: -v would rewrite backslashes in a pasted value
    /^repo1-s3-key=/        { print "repo1-s3-key=" ENVIRON["K"]; next }
    /^repo1-s3-key-secret=/ { print "repo1-s3-key-secret=" ENVIRON["S"]; next }
    /^repo1-cipher-pass=/   { print "repo1-cipher-pass=" ENVIRON["P"]; next }
    { print }' > "$TMP"
grep -q '<secret' "$TMP" && { rm -f "$TMP"; echo "A placeholder was left; nothing written."; exit 1; }
chown root:postgres "$TMP"; chmod 640 "$TMP"; mv "$TMP" "$CONF"
unset KEY SECRET PASS PASS2

echo
echo "Wrote $CONF (root:postgres, 640). Testing that pgBackRest can reach the bucket:"
if sudo -u postgres pgbackrest --stanza=yzi --log-level-console=warn repo-ls >/dev/null; then
  echo "  R2 answered. Done: backup-enable.sh can run next."
else
  echo "  R2 did not answer as expected. Check the key, secret and bucket name, then run this again."
  exit 1
fi

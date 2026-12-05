#!/usr/bin/env bash
# Writes the server's half of the nightly locked dump (spec 0005, slice 5 task 18; AC-5, AC-8) from prompts. The
# owner runs this in their own terminal, so the upload token never passes through a chat, a log or a command line:
#
#   ssh -t YZINEW 'bash /root/yzi-postgres/dump-setup.sh'
#
# Before you run it (task 17, see RUNBOOK.md "Locked daily dump"): the upload token and the read only restore
# token exist, the lock rule and lifecycle rule "dumps" are on yzi-pg-backup, and the age key pair is made on
# your computer with the private key in the password manager.
#
# It writes:
#   /etc/yzi/pg-dump.age.pub   root, 644   the age PUBLIC key (not secret); the private key never comes here
#   /etc/yzi/r2-dump.conf      root, 600   endpoint, bucket and the UPLOAD token's key pair
# Running it again replaces both files.
set -euo pipefail
umask 077

APP_ENV=/home/yzi/yzi-backend/.env
DIR=/etc/yzi
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
[ -t 0 ] || { echo "Run this in an interactive terminal: ssh -t YZINEW 'bash /root/yzi-postgres/dump-setup.sh'"; exit 1; }

ACCOUNT=$(grep -E '^R2_ACCOUNT_ID=' "$APP_ENV" | head -1 | cut -d= -f2- | tr -d '"'"'"' \r')
[[ "$ACCOUNT" =~ ^[0-9a-f]{32}$ ]] || { echo "No valid R2_ACCOUNT_ID in $APP_ENV."; exit 1; }
echo "R2 account (from the backend .env): ${ACCOUNT:0:6}...   bucket: yzi-pg-backup"
echo

read -rp "age PUBLIC key (the age1... line age-keygen printed; not secret): " PUBKEY
PUBKEY=$(tr -d ' \r' <<<"$PUBKEY")
[[ "$PUBKEY" =~ ^age1[0-9a-z]{58}$ ]] || { echo "That is not an age public key (age1 plus 58 characters)."; exit 1; }
echo "Now the UPLOAD token (Object Read & Write, yzi-pg-backup only)."
read -rsp "Upload token access key id (hidden): " KEY; echo
read -rsp "Upload token secret access key (hidden): " SECRET; echo
[ -n "$KEY" ] && [ -n "$SECRET" ] || { echo "Both values are needed."; exit 1; }
echo
read -rp "Are the age PRIVATE key and the read only restore token in your password manager (not on any server)? Type yes: " saved
[ "$saved" = yes ] || { echo "Nothing written. Save them first, then run this again."; exit 1; }

# needrestart only lists (never asks or restarts) and apt never opens a dialog: this must not wait on a screen.
command -v age >/dev/null || { echo "== installing age"; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y -q age >/dev/null; }
install -d -m 755 -o root -g root "$DIR"
tmp=$(mktemp "$DIR/.pub.XXXXXX"); printf '%s\n' "$PUBKEY" > "$tmp"; chmod 644 "$tmp"; mv "$tmp" "$DIR/pg-dump.age.pub"
tmp=$(mktemp "$DIR/.conf.XXXXXX")
printf 'endpoint=%s.r2.cloudflarestorage.com\nbucket=yzi-pg-backup\nkey=%s\nsecret=%s\n' "$ACCOUNT" "$KEY" "$SECRET" > "$tmp"
unset KEY SECRET
chmod 600 "$tmp"; mv "$tmp" "$DIR/r2-dump.conf"
ls -l "$DIR"
echo
echo "Next: bash /root/yzi-postgres/install-backups.sh, one dump by hand, then dump-probe.sh (RUNBOOK.md)."

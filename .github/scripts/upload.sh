#!/usr/bin/env bash
# Uploads the built client and server, then tells Passenger to restart the app.
# Usage: upload.sh <release>, with FTP_HOST, FTP_PORT, FTP_USER and LFTP_PASSWORD set.
# LOG_TOKEN opens the log page (php/logs.php) to whoever has it. Only its hash is
# uploaded. When it's empty the hash is too, which closes the page.
#
# The host's FTP server doesn't shorten a file it overwrites: a new version that
# is smaller keeps the end of the old one. lftp's mirror therefore deletes each
# old file first, which is its default; don't add --overwrite. Without --delete
# it touches nothing else, such as data/, node_modules/ and .htaccess.
set -euo pipefail
LOG_TOKEN=${LOG_TOKEN:-}
if [[ -n $LOG_TOKEN && ! $LOG_TOKEN =~ ^[[:graph:]]{40,}$ ]]; then
  echo "::error::LOG_TOKEN must be at least 40 characters, without spaces or line breaks. Create one with: openssl rand -hex 32"
  exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/public" "$stage/server" "$stage/tmp"
cp php/logs.php "$stage/public/"
cp -R server/dist server/package.json "$stage/server/"
if [[ -n $LOG_TOKEN ]]; then
  printf %s "$LOG_TOKEN" | sha256sum | cut -d ' ' -f 1
fi > "$stage/server/log-token.sha256"
echo "$1" > "$stage/tmp/restart.txt"

lftp --norc --env-password -u "$FTP_USER" -p "$FTP_PORT" "ftp://$FTP_HOST" -e "
  set cmd:fail-exit yes
  set net:timeout 30
  set net:max-retries 3
  set net:reconnect-interval-base 5
  set ftp:ssl-allow no
  set mirror:set-permissions no
  mirror --reverse --transfer-all --verbose client/dist/ /public_html/
  mirror --reverse --transfer-all --verbose $stage/public/ /public_html/
  mirror --reverse --transfer-all --verbose $stage/server/ /ekorrhjulet-server/
  mirror --reverse --transfer-all --verbose $stage/tmp/ /ekorrhjulet-server/tmp/
  exit
"

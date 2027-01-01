#!/usr/bin/env bash
# Uploads the built client and server, then tells Passenger to restart the app.
# Usage: upload.sh <release>, with FTP_HOST, FTP_PORT, FTP_USER and LFTP_PASSWORD set.
#
# The host's FTP server doesn't shorten a file it overwrites: a new version that
# is smaller keeps the end of the old one. lftp's mirror therefore deletes each
# old file first, which is its default; don't add --overwrite. Without --delete
# it touches nothing else, such as data/, node_modules/ and .htaccess.
set -euo pipefail
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/server" "$stage/tmp"
cp -R server/dist server/package.json "$stage/server/"
echo "$1" > "$stage/tmp/restart.txt"

lftp --norc --env-password -u "$FTP_USER" -p "$FTP_PORT" "ftp://$FTP_HOST" -e "
  set cmd:fail-exit yes
  set net:timeout 30
  set net:max-retries 3
  set net:reconnect-interval-base 5
  set ftp:ssl-allow no
  set mirror:set-permissions no
  mirror --reverse --transfer-all --verbose client/dist/ /public_html/
  mirror --reverse --transfer-all --verbose $stage/server/ /ekorrhjulet-server/
  mirror --reverse --transfer-all --verbose $stage/tmp/ /ekorrhjulet-server/tmp/
  exit
"

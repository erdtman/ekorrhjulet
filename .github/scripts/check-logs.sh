#!/usr/bin/env bash
# Checks that the log page at <origin> is closed to strangers and, when LOG_TOKEN
# is set, that it shows the log of <release> to someone with the token.
# Usage: check-logs.sh <origin> <release>, with LOG_TOKEN set or empty.
set -euo pipefail
url=$1/logs.php release=$2
body=$(mktemp)
trap 'rm -f "$body"' EXIT

# Never print the body: this log is public, and the app's log isn't.
fail() { echo "::error::$1 The app itself is up."; exit 1; }
get() { curl -sS --max-time 30 -o "$body" -w '%{http_code}' -H @- "$url" <<< "${1:-X-None: none}" || true; }

status=$(get)
if grep -q '<?php' "$body"; then
  fail "The host doesn't run PHP, so the log page doesn't work. Turn PHP on for the site in the Inleed control panel."
fi
if [[ -z ${LOG_TOKEN:-} ]]; then
  [[ $status == 503 ]] || fail "Without a LOG_TOKEN secret the log page should be closed (503), but it answered $status."
  echo "::notice::The log page is closed. Add a LOG_TOKEN secret and deploy again to open it."
  exit 0
fi
[[ $status == 401 ]] || fail "The log page should refuse a request without the token (401), but it answered $status."
status=$(get "X-Log-Token: $LOG_TOKEN")
[[ $status == 200 ]] || fail "The log page should accept the token (200), but it answered $status."
grep -qF "started release $release" "$body" || fail "The log page doesn't show that $release started, so it can't read the app's log."
echo "The log page works, and is closed without the token"

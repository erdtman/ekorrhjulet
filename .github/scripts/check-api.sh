#!/usr/bin/env bash
# Waits until the API at <origin> runs <release>; fails if it never does.
# Usage: check-api.sh <origin> <release>
set -euo pipefail
origin=$1 release=$2
deadline=$((SECONDS + ${CHECK_TIMEOUT:-180}))
body=$(mktemp)
trap 'rm -f "$body"' EXIT

while :; do
  : > "$body"
  status=$(curl -sS --max-time 30 -o "$body" -w '%{http_code}' "$origin/api/health") || true
  running=$(jq -r 'if .ok == true then .release // "unknown" else empty end' "$body" 2>/dev/null) || running=
  if [[ $status == 200 && $running == "$release" ]]; then
    echo "The API is up and runs $release"
    exit 0
  fi
  # Never print the body: this log is public, and a host's error page can hold settings.
  echo "Not yet: HTTP $status, release ${running:-none}"
  ((SECONDS < deadline)) || break
  sleep "${CHECK_INTERVAL:-5}"
done

if [[ -n $running ]]; then
  echo "::error::The API still runs $running, so the app did not restart. Restart it in the Inleed control panel."
else
  error_id=$(sed 's/<[^>]*>//g' "$body" | grep -A3 'Error ID' | grep -oE '\b[0-9a-f]{8}\b' | head -1) || true
  echo "::error::The API did not come up with this release (HTTP $status). Look for the reason in the log (see Logs in README.md), or else in the domain's error log in the Inleed control panel${error_id:+, under error ID $error_id}."
fi
exit 1

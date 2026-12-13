#!/usr/bin/env bash
set -o pipefail

if [[ $# -ne 1 || -z "$1" ]]; then
  echo "Usage: bash $0 YOUR_API_KEY" >&2
  exit 1
fi

limit=60
cert='.local/certs/root.crt'
url='https://localhost:8443/api/v1/event-drafts'

for ((i = 1; i <= limit + 1; i++)); do
  result=$(
    printf 'X-API-Key: %s\n' "$1" |
      curl -sS --max-time 10 --cacert "$cert" -H @- \
        -o /dev/null -w '%{http_code} Retry-After=%header{retry-after}' \
        "$url"
  ) || exit 1

  printf 'Request %02d: %s\n' "$i" "$result"

  if ((i <= limit)); then
    if [[ ${result%% *} != 200 ]]; then
      echo "FAIL: expected 200 on request $i." >&2
      exit 1
    fi
  elif [[ "$result" != '429 Retry-After=60' ]]; then
    echo 'FAIL: expected 429 with Retry-After=60 on request 61.' >&2
    exit 1
  fi
done

echo 'PASS: 60 requests accepted, request 61 rate-limited.'

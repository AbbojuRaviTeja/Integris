#!/usr/bin/env bash
# A few quick checks that a release is alive from the outside. Usage: smoke-test.sh https://app.example.com
set -euo pipefail
url="${1:?address}"
fail() { echo "SMOKE TEST FAILED: $1" >&2; exit 1; }

status=$(curl -s -o /dev/null -w '%{http_code}' --retry 5 --retry-delay 5 --retry-all-errors "$url/login")
[ "$status" = "200" ] || fail "the sign-in page answered $status"

# The API is reachable through the load balancer, and refuses a request with no key.
status=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$url/v1/events/ingest")
[ "$status" = "401" ] || fail "event ingestion answered $status without a key (expected 401)"

# Security headers are present.
headers=$(curl -s -D - -o /dev/null "$url/login")
echo "$headers" | grep -qi '^x-content-type-options: nosniff' || fail "missing X-Content-Type-Options"
echo "$headers" | grep -qi '^strict-transport-security' || fail "missing Strict-Transport-Security"
echo "Smoke test passed."

#!/usr/bin/env bash
# Deploy the kyodai-info.web.app redirect (public-redirect/) ONLY.
# The --config flag is the whole point: without it, firebase.json used to
# point hosting at the old Flutter build and a bare deploy would replace
# the redirect with the legacy app. firebase.json no longer has a hosting
# block, so a bare `firebase deploy --only hosting` now fails instead.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Preview first: firebase hosting:channel:deploy preview --config firebase.cutover.json --project kyodai-sns"
read -r -p "Deploy redirect to live (kyodai-info.web.app)? [y/N] " ans
[ "$ans" = "y" ] || { echo "aborted"; exit 1; }
firebase deploy --config firebase.cutover.json --only hosting --project kyodai-sns

#!/usr/bin/env bash
# Deploy Firestore/Storage rules + indexes ONLY (never hosting).
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Run rules tests first: cd firestore-tests && npm test"
read -r -p "Deploy rules/indexes/storage to kyodai-sns? [y/N] " ans
[ "$ans" = "y" ] || { echo "aborted"; exit 1; }
firebase deploy --only firestore:rules,firestore:indexes,storage --project kyodai-sns

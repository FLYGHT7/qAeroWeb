#!/usr/bin/env bash
# Packs the release that is already built: bash deploy/pack.sh <file.tgz>
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
tar -czf "${1:?usage: pack.sh <file.tgz>}" --exclude=node_modules --exclude='.env*' --exclude=apps/api/test \
  package.json package-lock.json shared samples apps/api apps/web/package.json apps/web/dist

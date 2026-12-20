#!/usr/bin/env bash
# Builds the current commit and publishes it to the VPS, from your computer:
#   bash deploy/publish.sh [ssh-host]
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
host="${1:-vps}"

[[ -z "$(git status --porcelain -- apps shared samples deploy package.json package-lock.json)" ]] ||
  { echo "There are uncommitted changes. Publish only what is saved in Git." >&2; exit 1; }
sha=$(git rev-parse HEAD)
npm ci --no-audit --no-fund
npm run build

file=$(mktemp --suffix=.tgz)
trap 'rm -f -- "$file"' EXIT
bash deploy/pack.sh "$file"
echo "Release ${sha:0:7}, $(du -h "$file" | cut -f1)"
remote="/tmp/visor-$sha.tgz"
scp -q "$file" "$host:$remote"
# -t lets you type the sudo password on the VPS.
ssh -t "$host" "chmod 644 $remote; sudo -u visor-deploy sh -c '/usr/local/libexec/visor-receive publish $sha < $remote'; code=\$?; rm -f $remote; exit \$code"

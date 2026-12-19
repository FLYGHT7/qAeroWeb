#!/usr/bin/env bash
# Compila el commit actual y lo publica en la VPS, desde tu equipo:
#   bash deploy/publish.sh [servidor-ssh]
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
host="${1:-vps}"

[[ -z "$(git status --porcelain -- apps shared muestras deploy package.json package-lock.json)" ]] ||
  { echo "Hay cambios sin commit. Publica solo lo que está guardado en Git." >&2; exit 1; }
sha=$(git rev-parse HEAD)
npm ci --no-audit --no-fund
npm run build

file=$(mktemp --suffix=.tgz)
trap 'rm -f -- "$file"' EXIT
tar -czf "$file" --exclude=node_modules --exclude='.env*' --exclude=apps/api/test \
  package.json package-lock.json shared muestras apps/api apps/web/package.json apps/web/dist
echo "Versión ${sha:0:7}, $(du -h "$file" | cut -f1)"
remote="/tmp/visor-$sha.tgz"
scp -q "$file" "$host:$remote"
# -t permite escribir la contraseña de sudo en la VPS.
ssh -t "$host" "chmod 644 $remote; sudo -u visor-deploy sh -c '/usr/local/libexec/visor-receive publish $sha < $remote'; code=\$?; rm -f $remote; exit \$code"

#!/usr/bin/env bash
# Empaqueta la versión ya compilada: bash deploy/pack.sh <archivo.tgz>
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
tar -czf "${1:?uso: pack.sh <archivo.tgz>}" --exclude=node_modules --exclude='.env*' --exclude=apps/api/test \
  package.json package-lock.json shared muestras apps/api apps/web/package.json apps/web/dist

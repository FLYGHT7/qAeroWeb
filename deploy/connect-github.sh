#!/usr/bin/env bash
# Conecta GitHub Actions con la VPS, desde tu equipo. Se puede repetir:
#   bash deploy/connect-github.sh
# Pide la contraseña de tu llave SSH y la de sudo en la VPS.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
repo=FLYGHT7/web_viewer_map name=flight7maps.duckdns.org ip=77.216.129.45 host="${1:-vps}"
key="$HOME/.ssh/visor-actions"

token=$(node --env-file=.env -p 'process.env.VITE_CESIUM_ION_TOKEN?.trim() ?? ""')
[[ -n "$token" ]] || { echo "Falta VITE_CESIUM_ION_TOKEN en .env" >&2; exit 1; }
# La huella de la VPS sale de la que ya aceptaste en este equipo, no de la red.
known=$(ssh-keygen -F "$ip" | grep -v '^#')
[[ -n "$known" ]] || { echo "Este equipo no conoce la VPS. Entra una vez con: ssh $host" >&2; exit 1; }

echo "== 1/3 Llave solo para publicar el visor"
[[ -f $key ]] || ssh-keygen -q -t ed25519 -N '' -C visor-actions -f "$key"

echo "== 2/3 VPS: instalador, nginx y llave"
folder=visor-deploy-$(date +%s)
tar -cz deploy -C "$HOME/.ssh" visor-actions.pub | ssh "$host" "mkdir -p $folder && tar -xz -C $folder && mv $folder/visor-actions.pub $folder/deploy/"
ssh -t "$host" "sudo bash $folder/deploy/install.sh $name; code=\$?; rm -rf $folder; exit \$code"
ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "visor-deploy@$ip" status

echo "== 3/3 GitHub: secretos y primera publicación"
gh secret set VISOR_VPS_SSH_KEY -R "$repo" < "$key"
gh secret set VISOR_VPS_KNOWN_HOSTS -R "$repo" <<< "$known"
gh secret set VITE_CESIUM_ION_TOKEN -R "$repo" <<< "$token"
gh variable set VISOR_VPS_HOST -R "$repo" --body "$ip"
gh variable set VISOR_SITE_URL -R "$repo" --body "https://$name"
gh variable set VISOR_DEPLOY_ENABLED -R "$repo" --body true
gh workflow run ci.yml -R "$repo" --ref main
echo "Listo. En unos minutos estará en https://$name"

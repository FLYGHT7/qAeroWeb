#!/usr/bin/env bash
# Connects GitHub Actions to the VPS, from your computer. Safe to repeat:
#   bash deploy/connect-github.sh
# Asks for your SSH key passphrase and your sudo password on the VPS.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
repo=FLYGHT7/qAeroWeb name=flyght7maps.duckdns.org ip=77.216.129.45 host="${1:-vps}"
key="$HOME/.ssh/visor-actions"

token=$(node --env-file=.env -p 'process.env.VITE_CESIUM_ION_TOKEN?.trim() ?? ""')
[[ -n "$token" ]] || { echo "VITE_CESIUM_ION_TOKEN is missing from .env" >&2; exit 1; }
# The VPS host key is the one you already accepted on this computer, not one from the network.
known=$(ssh-keygen -F "$ip" | grep -v '^#')
[[ -n "$known" ]] || { echo "This computer does not know the VPS. Connect once with: ssh $host" >&2; exit 1; }

echo "== 1/3 Key that can only publish the viewer"
[[ -f $key ]] || ssh-keygen -q -t ed25519 -N '' -C visor-actions -f "$key"

echo "== 2/3 VPS: installer, nginx and key"
folder=visor-deploy-$(date +%s)
tar -cz deploy -C "$HOME/.ssh" visor-actions.pub | ssh "$host" "mkdir -p $folder && tar -xz -C $folder && mv $folder/visor-actions.pub $folder/deploy/"
ssh -t "$host" "sudo bash $folder/deploy/install.sh $name; code=\$?; rm -rf $folder; exit \$code"
ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "visor-deploy@$ip" status

echo "== 3/3 GitHub: secrets and first release"
gh secret set VISOR_VPS_SSH_KEY -R "$repo" < "$key"
gh secret set VISOR_VPS_KNOWN_HOSTS -R "$repo" <<< "$known"
gh secret set VITE_CESIUM_ION_TOKEN -R "$repo" <<< "$token"
gh variable set VISOR_VPS_HOST -R "$repo" --body "$ip"
gh variable set VISOR_SITE_URL -R "$repo" --body "https://$name"
gh variable set VISOR_DEPLOY_ENABLED -R "$repo" --body true
gh workflow run ci.yml -R "$repo" --ref main
echo "Done. It will be at https://$name in a few minutes"

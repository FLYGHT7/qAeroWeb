#!/usr/bin/env bash
# Viewer administration tasks on the VPS. install.sh copies it to /usr/local/sbin/visor-admin.
#   visor-admin create                     creates the first Admin
#   visor-admin reset-two-factor <email>   for the only Admin, after losing the phone and the codes
#   visor-admin cesium-token               saves the Cesium ion token, or removes it, and restarts the viewer
#   visor-admin load-demo                  adds the Honduras and Santa Rosa maps
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run it with sudo." >&2; exit 1; }

# The password goes in the environment and not as an argument, which anyone could see in the process list.
run() {
  set -a; . /etc/visor/deploy.env; set +a
  cd /srv/visor/current/apps/api
  sudo -u visor-deploy --preserve-env=DATABASE_URL,VIEWER_ADMIN_EMAIL,VIEWER_ADMIN_PASSWORD,VIEWER_ADMIN_NAME \
    /usr/local/bin/node "$@"
}

case "${1:-}" in
  create)
    read -rp "Name: " VIEWER_ADMIN_NAME
    read -rp "Email: " VIEWER_ADMIN_EMAIL
    read -rsp "Password (12 characters or more): " VIEWER_ADMIN_PASSWORD; echo
    read -rsp "Repeat the password: " again; echo
    [[ "$VIEWER_ADMIN_PASSWORD" == "$again" ]] || { echo "They do not match." >&2; exit 1; }
    export VIEWER_ADMIN_NAME VIEWER_ADMIN_EMAIL VIEWER_ADMIN_PASSWORD
    run src/create-admin.ts ;;
  reset-two-factor) run src/reset-two-factor.ts "${2:-}" ;;
  cesium-token)
    read -rsp "Cesium ion token (empty to remove it): " token; echo
    [[ -z "$token" || "$token" =~ ^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2}$ ]] || { echo "That is not a Cesium ion token." >&2; exit 1; }
    file=/etc/visor/visor.env
    umask 077
    new=$(mktemp "$file.XXXXXX")
    trap 'rm -f -- "$new"' EXIT
    # The second part ends the last line, if it was left open.
    sed -e '/^VIEWER_CESIUM_TOKEN=/d' -e '$a\' "$file" > "$new"
    if [[ -n "$token" ]]; then printf 'VIEWER_CESIUM_TOKEN=%s\n' "$token" >> "$new"; fi
    mv -- "$new" "$file"
    systemctl restart visor.service
    echo "Saved. Reload the site to see the change." ;;
  load-demo) run src/seed.ts --pilot ;;
  *) sed -n '3,6p' "$0" >&2; exit 2 ;;
esac

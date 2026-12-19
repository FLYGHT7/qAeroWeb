#!/usr/bin/env bash
# Tareas de administración del visor en la VPS. install.sh lo copia a /usr/local/sbin/visor-admin.
#   visor-admin create                     crea el primer Admin
#   visor-admin reset-two-factor <correo>  para el único Admin que perdió el teléfono y los códigos
#   visor-admin load-demo                  añade los mapas de Honduras y Santa Rosa
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo." >&2; exit 1; }

# La contraseña viaja por el entorno y no como argumento, que cualquiera vería en la lista de procesos.
run() {
  set -a; . /etc/visor/deploy.env; set +a
  cd /srv/visor/current/apps/api
  sudo -u visor-deploy --preserve-env=DATABASE_URL,VIEWER_ADMIN_EMAIL,VIEWER_ADMIN_PASSWORD,VIEWER_ADMIN_NAME \
    /usr/local/bin/node "$@"
}

case "${1:-}" in
  create)
    read -rp "Nombre: " VIEWER_ADMIN_NAME
    read -rp "Correo: " VIEWER_ADMIN_EMAIL
    read -rsp "Contraseña (12 caracteres o más): " VIEWER_ADMIN_PASSWORD; echo
    read -rsp "Repite la contraseña: " again; echo
    [[ "$VIEWER_ADMIN_PASSWORD" == "$again" ]] || { echo "No coinciden." >&2; exit 1; }
    export VIEWER_ADMIN_NAME VIEWER_ADMIN_EMAIL VIEWER_ADMIN_PASSWORD
    run src/create-admin.ts ;;
  reset-two-factor) run src/reset-two-factor.ts "${2:-}" ;;
  load-demo) run src/seed.ts --pilot ;;
  *) sed -n '3,5p' "$0" >&2; exit 2 ;;
esac

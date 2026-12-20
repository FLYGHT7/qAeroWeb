#!/usr/bin/env bash
# Primera instalación del visor en la VPS compartida. Como root:
#   bash install.sh <nombre-dns>
# Necesita a su lado los demás archivos de deploy/. Se puede repetir. Solo crea cosas del visor.
set -euo pipefail

die() { echo "ERROR: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

[[ $EUID -eq 0 ]] || die "ejecútalo como root"
NAME="${1:-}"
[[ "$NAME" =~ ^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$ ]] || die "uso: bash install.sh <nombre-dns>"
cd "$(dirname "$(readlink -f "$0")")"

step "Comprobaciones"
for f in receive_release.py visor.service visor.nginx.conf visor-proxy.conf visor-ratelimit.conf visor-admin.sh sudoers.visor-deploy; do
  [[ -f $f ]] || die "falta el archivo $f"
done
for c in nginx certbot psql pg_dump openssl visudo ss curl python3; do
  command -v "$c" >/dev/null || die "falta el programa $c"
done
[[ -x /usr/local/bin/npm ]] || die "falta /usr/local/bin/npm"
[[ "$(/usr/local/bin/node -v)" == v26.* ]] || die "/usr/local/bin/node debe ser Node 26"
if ss -ltn | grep -qE ':8004\b' && ! systemctl is-active --quiet visor.service; then
  die "otro programa usa el puerto 8004"
fi
server_ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org)
dns_ip=$(getent ahostsv4 "$NAME" | awk 'NR==1 {print $1}' || true)
[[ "$dns_ip" == "$server_ip" ]] || die "$NAME apunta a '${dns_ip:-nada}' y este servidor es $server_ip"

step "GDAL para convertir las importaciones"
python3 -I -c 'from osgeo import gdal' 2>/dev/null || {
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends python3-gdal
}
python3 -I -c 'from osgeo import gdal; print("GDAL", gdal.__version__)'

step "Cuentas y carpetas"
id visor >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin visor
id visor-deploy >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash visor-deploy
install -d -o visor-deploy -g visor-deploy -m 0755 /srv/visor /srv/visor/releases
install -d -o visor-deploy -g visor-deploy -m 0700 /srv/visor/backups
install -d -o root -g visor-deploy -m 0750 /etc/visor

step "Base de datos"
pg() { (cd /tmp && sudo -u postgres psql -v ON_ERROR_STOP=1 "$@"); }
exists() { [[ -n "$(pg -tAc "$1")" ]]; }
# visor es dueño de las tablas: migra y respalda. visor_app es el de la API: solo lee y escribe datos.
for role in visor visor_app; do
  exists "SELECT 1 FROM pg_roles WHERE rolname='$role'" ||
    pg -c "CREATE ROLE $role LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE" >/dev/null
done
exists "SELECT 1 FROM pg_database WHERE datname='visor'" || pg -c "CREATE DATABASE visor OWNER visor" >/dev/null
pg -d visor >/dev/null <<'SQL'
REVOKE ALL ON DATABASE visor FROM PUBLIC;
GRANT CONNECT ON DATABASE visor TO visor_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO visor_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO visor_app;
ALTER DEFAULT PRIVILEGES FOR ROLE visor IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO visor_app;
SQL

step "Archivos de configuración"
# Por la entrada estándar, para que la contraseña no salga en la lista de procesos.
new_password() { local value; value=$(openssl rand -hex 24); pg >/dev/null <<<"ALTER ROLE $1 PASSWORD '$value';"; printf %s "$value"; }
if [[ ! -f /etc/visor/deploy.env ]]; then
  password=$(new_password visor)
  (umask 077; printf 'DATABASE_URL=postgresql://visor:%s@127.0.0.1:5432/visor\n' "$password" > /etc/visor/deploy.env)
fi
if [[ ! -f /etc/visor/visor.env ]]; then
  password=$(new_password visor_app)
  (umask 077; printf 'DATABASE_URL=postgresql://visor_app:%s@127.0.0.1:5432/visor\nVIEWER_API_PORT=8004\nVIEWER_ORIGIN=https://%s\nVIEWER_SECRET_KEY=%s\n' \
    "$password" "$NAME" "$(openssl rand -base64 32)" > /etc/visor/visor.env)
fi
sed -i "s|^VIEWER_ORIGIN=.*|VIEWER_ORIGIN=https://$NAME|" /etc/visor/visor.env
chown root:visor-deploy /etc/visor/deploy.env; chmod 0640 /etc/visor/deploy.env
chown root:root /etc/visor/visor.env; chmod 0600 /etc/visor/visor.env

step "Receptor de versiones y servicio"
install -d -m 0755 /usr/local/libexec /usr/local/sbin /etc/nginx/snippets
install -o root -g root -m 0755 receive_release.py /usr/local/libexec/visor-receive
install -o root -g root -m 0750 visor-admin.sh /usr/local/sbin/visor-admin
visudo -cf sudoers.visor-deploy
install -o root -g root -m 0440 sudoers.visor-deploy /etc/sudoers.d/visor-deploy
install -m 0644 visor.service /etc/systemd/system/visor.service
systemctl daemon-reload
systemctl enable visor.service   # arranca con la primera versión publicada

if [[ -f visor-actions.pub ]]; then
  step "Llave de GitHub Actions"
  pubkey=$(cat visor-actions.pub)
  [[ "$pubkey" == ssh-ed25519\ * && "$pubkey" != *$'\n'* ]] || die "visor-actions.pub no es una llave pública ed25519"
  home=$(getent passwd visor-deploy | cut -d: -f6)
  install -d -o visor-deploy -g visor-deploy -m 0700 "$home/.ssh"
  # Esta llave solo puede ejecutar el receptor: ni consola ni túneles.
  printf 'restrict,command="/usr/local/libexec/visor-receive" %s\n' "$pubkey" > "$home/.ssh/authorized_keys"
  chown visor-deploy:visor-deploy "$home/.ssh/authorized_keys"
  chmod 0600 "$home/.ssh/authorized_keys"

  # El acceso por SSH está limitado a una lista de cuentas. Se añade visor-deploy a esa lista.
  access=/etc/ssh/sshd_config.d/00-acceso.conf
  if [[ -f $access ]] && grep -q '^AllowUsers ' "$access" && ! grep -qE '^AllowUsers .*\bvisor-deploy( |$)' "$access"; then
    before=$(mktemp); cat "$access" > "$before"
    sed -i '/^AllowUsers /s/[[:space:]]*$/ visor-deploy/' "$access"
    if ! sshd -t; then cat "$before" > "$access"; rm -f "$before"; die "sshd rechazó el cambio. Se dejó como estaba"; fi
    rm -f "$before"
    systemctl reload ssh
  fi
  allowed=$(sshd -T | grep -i '^allowusers ' || true)
  [[ -z "$allowed" ]] || grep -qi 'visor-deploy' <<< "$allowed" || die "SSH no permite entrar a visor-deploy"
fi

step "Certificado y nginx"
site=/etc/nginx/sites-available/visor
link=/etc/nginx/sites-enabled/visor
reload_nginx() {
  if ! nginx -t; then
    rm -f "$link" /etc/nginx/conf.d/visor-ratelimit.conf
    die "nginx rechazó la configuración del visor. Se retiró y nginx sigue como estaba"
  fi
  systemctl reload nginx
}
install -d -m 0755 /var/www/letsencrypt
if [[ ! -f /etc/letsencrypt/live/$NAME/fullchain.pem ]]; then
  cat > "$site" <<EOF
server {
    listen 80;
    server_name $NAME;
    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 503; }
}
EOF
  ln -sfn "$site" "$link"
  reload_nginx
  certbot certonly --non-interactive --agree-tos --webroot -w /var/www/letsencrypt \
    --deploy-hook "systemctl reload nginx" -d "$NAME"
fi
install -m 0644 visor-ratelimit.conf /etc/nginx/conf.d/visor-ratelimit.conf
install -m 0644 visor-proxy.conf /etc/nginx/snippets/visor-proxy.conf
sed "s/visor\.example\.com/$NAME/g" visor.nginx.conf > "$site"
ln -sfn "$site" "$link"
reload_nginx

step "Listo"
ss -ltn | grep -E ':(5432|8004)\b' | grep -vE '127\.0\.0\.1|\[::1\]' && echo "AVISO: PostgreSQL o la API escuchan fuera de esta máquina."
echo "Falta publicar la primera versión para https://$NAME (deploy/publish.sh, desde tu equipo)."

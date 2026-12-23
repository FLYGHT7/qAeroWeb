# Deploying to the VPS

Ubuntu 24.04 shared with other FLYGHT7 projects. Nginx with HTTPS in front, the API on `127.0.0.1:8004` and PostgreSQL on the same machine. It follows the `arcgis_qOLS` setup.

| Item | Value |
| --- | --- |
| Service account | `visor`, without shell access |
| Publishing account | `visor-deploy`; can only restart `visor.service` |
| Releases | `/srv/visor/releases/<commit>`; `current` and `previous` point to the active and the previous one |
| Backups | `/srv/visor/backups`, one before each migration; the last 10 are kept |
| API settings | `/etc/visor/visor.env`, readable only by root. Contains `VIEWER_SECRET_KEY` and the Cesium token |
| Migration settings | `/etc/visor/deploy.env` |
| PostgreSQL roles | `visor` owns the tables and migrates. `visor_app`, the API's role, only reads and writes data |

## First time

1. Create the name in DuckDNS with the IP address of the VPS.
2. From your computer, in the project folder:

   ```sh
   scp -r deploy vps:visor-deploy
   ssh -t vps 'sudo bash visor-deploy/install.sh flyght7maps.duckdns.org'
   bash deploy/publish.sh
   ssh -t vps 'sudo visor-admin create'
   ssh -t vps 'sudo visor-admin load-demo'
   ```

3. Sign in at `https://flyght7maps.duckdns.org`, set up two-step verification and save the recovery codes.
4. Copy `VIEWER_SECRET_KEY` from `/etc/visor/visor.env` to a password manager. Without it, every account has to set up verification again after restoring a backup.

`install.sh` is safe to repeat: it keeps passwords and keys. If Nginx rejects the configuration, the script removes it and leaves the other sites alone.

## Afterwards

```sh
bash deploy/publish.sh                                                        # publishes the current commit
ssh -t vps 'sudo -u visor-deploy /usr/local/libexec/visor-receive rollback'   # goes back to the previous release
ssh -t vps 'sudo journalctl -u visor -n 100 --no-pager'                       # logs
ssh -t vps 'sudo visor-admin cesium-token'                                     # terrain and 3D buildings
ssh -t vps 'sudo visor-admin reset-two-factor email@example.com'              # Admin without phone or codes
```

The Cesium token is kept only on the VPS, not in GitHub or in the build. The API gives it to every browser that opens the site, so in [Cesium ion](https://ion.cesium.com/tokens) limit it to `https://flyght7maps.duckdns.org`, the `assets:read` scope, Cesium World Terrain and Cesium OSM Buildings. Changing it does not need a new release.

Publishing checks that the new release responds; if it does not, it goes back to the previous one by itself. Migrations are not reverted: that is what the backup is for.

The security headers in `visor.nginx.conf` must match `apps/web/security-headers.ts`. A test checks it.

## Automatic publishing

GitHub Actions tests every change in `main` and publishes it if everything passes. To connect it, once:

```sh
bash deploy/connect-github.sh
```

It creates a key that can only run the release receiver on the VPS, and stores that key in GitHub. Actions has no `sudo`: if something in `deploy/` changes (nginx, service or receiver), run that command again. To pause publishing, set the variable `VISOR_DEPLOY_ENABLED` to `false`.

## Pending

- A daily backup outside the VPS, and a restore test. Today backups are only made when publishing.

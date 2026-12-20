# Despliegue en la VPS

Ubuntu 24.04 compartido con otros proyectos de FLYGHT7. Nginx con HTTPS delante, la API en `127.0.0.1:8004` y PostgreSQL en la misma máquina. Sigue el esquema de `arcgis_qOLS`.

| Elemento | Valor |
| --- | --- |
| Cuenta del servicio | `visor`, sin acceso a consola |
| Cuenta que publica | `visor-deploy`; solo puede reiniciar `visor.service` |
| Versiones | `/srv/visor/releases/<commit>`; `current` y `previous` apuntan a la activa y la anterior |
| Respaldos | `/srv/visor/backups`, uno antes de cada migración; se guardan los últimos 10 |
| Configuración de la API | `/etc/visor/visor.env`, solo la lee root. Contiene `VIEWER_SECRET_KEY` |
| Configuración para migrar | `/etc/visor/deploy.env` |
| Roles de PostgreSQL | `visor` es dueño de las tablas y migra. `visor_app`, el de la API, solo lee y escribe datos |

## Primera vez

1. Crea el nombre en DuckDNS con la IP de la VPS.
2. Desde tu equipo, en la carpeta del proyecto:

   ```sh
   scp -r deploy vps:visor-deploy
   ssh -t vps 'sudo bash visor-deploy/install.sh flyght7maps.duckdns.org'
   bash deploy/publish.sh
   ssh -t vps 'sudo visor-admin create'
   ssh -t vps 'sudo visor-admin load-demo'
   ```

3. Entra en `https://flyght7maps.duckdns.org`, configura la verificación en dos pasos y guarda los códigos de recuperación.
4. Copia `VIEWER_SECRET_KEY` de `/etc/visor/visor.env` a un gestor de contraseñas. Sin ella, un respaldo restaurado obliga a configurar de nuevo la verificación de cada cuenta.

`install.sh` se puede repetir: conserva contraseñas y claves. Si Nginx rechaza la configuración, la retira y no toca los otros sitios.

## Después

```sh
bash deploy/publish.sh                                                        # publica el commit actual
ssh -t vps 'sudo -u visor-deploy /usr/local/libexec/visor-receive rollback'   # vuelve a la versión anterior
ssh -t vps 'sudo journalctl -u visor -n 100 --no-pager'                       # registros
ssh -t vps 'sudo visor-admin reset-two-factor correo@ejemplo.com'             # Admin sin teléfono ni códigos
```

Publicar comprueba que la versión nueva responda; si falla, vuelve sola a la anterior. Las migraciones no se revierten: para eso está el respaldo.

Las cabeceras de seguridad de `visor.nginx.conf` deben coincidir con `apps/web/security-headers.ts`. Una prueba lo comprueba.

## Publicación automática

Cada cambio en `main` se prueba en GitHub Actions y, si todo pasa, se publica. Para conectarlo, una sola vez:

```sh
bash deploy/connect-github.sh
```

Crea una llave que en la VPS solo puede ejecutar el receptor de versiones, y guarda en GitHub esa llave y el token de Cesium. Actions no tiene `sudo`: si cambia algo de `deploy/` (nginx, servicio o receptor), repite ese comando. Para pausar la publicación, pon la variable `VISOR_DEPLOY_ENABLED` en `false`.

## Pendiente

- Respaldo diario fuera de la VPS y prueba de restauración. Hoy solo se respalda al publicar.

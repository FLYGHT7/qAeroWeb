# Fligh7 · Visor web de mapas

Visor local de las Fases 1 y 2. React y Vite muestran el mapa de Cesium. La API de Node.js guarda cuentas, permisos, proyectos y capas en PostgreSQL.

## Arranque local

Se requiere Node 26 y Docker Compose con acceso al daemon. Si ya tienes una instancia local de PostgreSQL, puedes indicar su conexión mediante `DATABASE_URL` en `.env`. El arranque usará esa instancia.

```sh
npm ci
cp -n .env.example .env
```

Configura `VIEWER_DB_PASSWORD` en `.env` para Compose o indica `DATABASE_URL`. Después ejecuta:

```sh
npm run dev:local
```

Abre [el visor local](http://127.0.0.1:5175/). El arranque espera la base, aplica las migraciones y carga un proyecto ficticio. Puedes repetirlo sobre el mismo volumen. La API escucha en `127.0.0.1:3005` y PostgreSQL en `127.0.0.1:55434` por defecto. Los puertos se configuran en `.env`. Si se usa Docker, `docker compose stop db` detiene la base conservando el volumen.

## Cuentas y permisos

El visor pide iniciar sesión. Para crear el primer Admin, escribe `VIEWER_ADMIN_EMAIL` y `VIEWER_ADMIN_PASSWORD` (al menos 12 caracteres) en `.env`, ejecuta este comando con la base en marcha y borra después esas dos líneas:

```sh
npm run admin:create
```

Si ya hay un Admin, el comando no cambia nada. Las demás cuentas se crean desde **Cuenta → Usuarios** con una contraseña temporal que cada persona puede cambiar.

| Rol | Proyectos | Compartir |
| --- | --- | --- |
| Admin | Ve y edita todos. | Da consulta a cuentas Viewer y edición a cuentas WebEditor. |
| WebEditor | Crea proyectos y edita los suyos y los que Admin le asigne. | Da y retira consulta a cuentas Viewer, por correo. |
| Viewer | Consulta los que le compartan. | No. |

- La regla de permisos está en `apps/api/src/access.ts` y la usan todas las rutas, incluido el GeoJSON. Un proyecto sin acceso responde 404, igual que uno inexistente.
- Al pasar un WebEditor a Viewer, sus permisos de edición quedan como consulta y no vuelven si recupera el rol.
- Retirar un acceso surte efecto en la siguiente petición. Las capas que ya estaban dibujadas en una pestaña abierta siguen en pantalla hasta que se recargue.
- Las sesiones duran 8 horas. Desactivar una cuenta o restablecer su contraseña las cierra.
- Los proyectos de muestra no tienen dueño: solo los ve Admin hasta que los comparta.

## Santa Rosa y prueba de carga

Con la base en marcha, ejecuta `npm run db:seed:pilot` desde otra terminal. Este paso usa Python 3 y el módulo `osgeo` para descargar y preparar las muestras del piloto. Si ya descargaste los GeoJSON de origen, indica el directorio absoluto. [GDAL para Python](https://gdal.org/en/stable/api/python/python_bindings.html) · [Inventario del piloto](planes/00-alcance-del-piloto.md)

```sh
npm run db:seed:pilot -- /ruta/a/los/geojson
```

Recarga el visor. **Santa Rosa** usa el polígono original de 3 km y el marcador AIP como capas independientes. **Prueba de carga** permite activar la capa de Áreas Protegidas bajo demanda. La preparación del piloto excluye de la muestra los polígonos que GDAL marca como inválidos y conserva intactos los archivos de origen. La carga de muestras solo añade los proyectos que falten y no modifica los existentes.

## Verificación

Las pruebas necesitan PostgreSQL en marcha. Crean y vacían su propia base, `web_viewer_map_test`, y no tocan la del visor.

```sh
npm test
npm run typecheck
npm run build
curl -fsS http://127.0.0.1:3005/api/health
```

Con la API local activa, puedes abrir también la compilación usando `npm exec -w @fligh7/viewer-web -- vite preview --port 4175`.

1. En **Santa Rosa**, desactiva el marcador y cambia de 2D a 3D y de vuelta a 2D. El área azul debe seguir en pantalla y el marcador debe continuar desactivado hasta que lo vuelvas a activar.
2. En **Prueba de carga**, activa Áreas Protegidas. El panel muestra el tamaño recibido, el tiempo de descarga y el tiempo desde la solicitud hasta el render. Las mediciones requieren entrar como Admin. Cambia de proyecto y vuelve tres veces para medir ambos casos con el mismo equipo. Registra la mediana, el navegador y si WebGL está usando la GPU o software.
3. Si Áreas Protegidas supera una mediana de 5 s hasta dibujarse, usa la medición para evaluar simplificación por nivel de zoom en la Fase 3.

La API de esta fase solo está prevista para uso local y escucha en loopback. Antes de publicarla detrás de Nginx (Fase 6) hay que definir `VIEWER_ORIGIN` y `trust proxy`; sin este último, el límite de intentos de inicio de sesión por dirección cuenta a todas las personas juntas. Los originales de futuras importaciones se conservarán como `bytea` junto a sus metadatos, separados del GeoJSON normalizado que entrega el visor.

### Estado de la verificación

Verificado con PostgreSQL 17 en Docker, Chrome 159 en Linux y WebGL por GPU (NVIDIA RTX 3050 Laptop vía ANGLE). Tipado, pruebas de la API (18/18) y compilación correctos. `/api/health` responde con la base en estado `ok`.

- **Santa Rosa:** el área azul y el marcador se dibujan en su posición. Al mover el mapa, apagar el marcador y cambiar entre 2D y 3D, se conservan la vista y las capas. La primera versión volvía al encuadre del proyecto al pasar de 2D a 3D; se corrigió en la Fase 2.
- **Prueba de carga (Áreas Protegidas):** 6612,7 kB. La API la entrega en unos 0,05 s y el navegador reporta una descarga de 0,1 s. Tres mediciones de solicitud a render: 2 s, 1,4 s y 1,3 s. Mediana de 1,4 s, por debajo del umbral de 5 s, así que no hace falta simplificación por zoom por ahora.
- **Muestra:** 238 de 254 geometrías válidas; 16 omitidas por GDAL.

Pendiente de repetir con un mapa base más pesado o desde un VPS: las cifras son locales y con la capa ya en caché del sistema.

**Fase 2.** Las pruebas cubren cada ruta como anónimo, Admin, WebEditor y Viewer con y sin acceso, además de sesión vencida, cuenta desactivada, cambio de rol, último Admin, límite de intentos y origen ajeno. En Chrome se recorrió el flujo completo: Admin crea las cuentas, WebEditor crea y comparte un proyecto, y Viewer lo abre y deja de verlo al retirarle el acceso. Los paneles se revisaron a 1916, 520, 390 y 320 px de ancho.

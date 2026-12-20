# FLYGHT7 · Visor web de mapas

Visor local de las Fases 1 a 5. React y Vite muestran el mapa de Cesium. La API de Node.js guarda cuentas, permisos, proyectos y capas en PostgreSQL.

## Arranque local

Se requiere Node 26, Docker Compose con acceso al daemon y Python 3 con GDAL (`python3-gdal` en Ubuntu, `python-gdal` en Arch) para importar archivos. Si ya tienes una instancia local de PostgreSQL, puedes indicar su conexión mediante `DATABASE_URL` en `.env`. El arranque usará esa instancia.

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

Si ya hay un Admin, el comando no cambia nada. Las demás personas tienen dos caminos:

- **Registrarse** con **Crear cuenta** en la pantalla de inicio. Quedan como WebEditor y no pueden entrar hasta que un Admin las aprueba en **Cuenta → Usuarios**. El correo no se comprueba, así que hay que aprobar solo a quien se conoce. Se aceptan 5 registros por hora desde una dirección y 50 solicitudes sin revisar. El registro responde lo mismo si el correo ya tenía cuenta.
- **Recibir la cuenta de un Admin**, con una contraseña temporal que deben cambiar al entrar.

### Verificación en dos pasos

Es obligatoria para Admin y WebEditor, y opcional para Viewer. Al entrar por primera vez, el visor muestra un QR para una app de códigos (Google Authenticator, Microsoft Authenticator, Aegis u otra compatible con TOTP) y entrega diez códigos de recuperación de un solo uso.

- La API necesita `VIEWER_SECRET_KEY` en `.env` y no arranca sin ella. Créala con `openssl rand -base64 32`. Cifra los secretos de la verificación, así que una copia de la base no basta para generar códigos. Guárdala aparte de los respaldos: si se pierde, hay que restablecer la verificación de cada cuenta.
- Con la contraseña correcta hay diez minutos para escribir el código. Cada código sirve una vez. Se permiten 8 intentos cada diez minutos y 50 al día.
- Para cambiar de teléfono o pedir códigos nuevos: **Cuenta → Verificación en dos pasos**.
- Si alguien pierde el teléfono y sus códigos, otro Admin la restablece desde **Cuenta → Usuarios**. Si se trata del único Admin, en el servidor: `npm run admin:reset-two-factor -- correo@ejemplo.com`.
- Pasar una cuenta de Viewer a WebEditor o Admin cierra sus sesiones.

`VITE_CESIUM_ION_TOKEN` es opcional y solo hace falta en producción. El mapa funciona sin él. El navegador lo recibe, así que debe limitarse al dominio del visor y al permiso `assets:read`. Las demás variables de `.env` no llegan al navegador.

| Rol | Proyectos | Compartir |
| --- | --- | --- |
| Admin | Ve y edita todos. | Da consulta a cualquier cuenta y edición a cuentas WebEditor. |
| WebEditor | Crea proyectos y edita los suyos y los que Admin le asigne. Los que otro editor le comparte solo los consulta. | Da y retira consulta a otras cuentas, por correo. |
| Viewer | Consulta los que le compartan. | No. |

- La regla de permisos está en `apps/api/src/access.ts` y la usan todas las rutas, incluido el GeoJSON. Un proyecto sin acceso responde 404, igual que uno inexistente.
- Al pasar un WebEditor a Viewer, sus permisos de edición quedan como consulta y no vuelven si recupera el rol.
- Retirar un acceso surte efecto en la siguiente petición. Las capas que ya estaban dibujadas en una pestaña abierta siguen en pantalla hasta que se recargue.
- Las sesiones duran 8 horas. Desactivar una cuenta o restablecer su contraseña las cierra.
- Los proyectos de muestra no tienen dueño: solo los ve Admin hasta que los comparta.

## Importar y editar capas

Admin y WebEditor importan desde **Proyecto → Capas**. El archivo se guarda completo o no se guarda nada.

| Formato | Qué se conserva | Qué no se importa |
| --- | --- | --- |
| GeoJSON (`.geojson`, `.json`) | Geometrías y atributos. Acepta el CRS declarado con un código EPSG o CRS84. | Estilos. |
| Shapefile en ZIP | Geometrías y atributos. Requiere `.shp`, `.shx` y `.dbf`. Cada Shapefile del ZIP crea una capa. | Simbología `.sld`, `.lyr` y medidas M. |
| KML y KMZ | Geometrías, nombre, descripción y `ExtendedData`. Cada carpeta con elementos crea una capa. Del KMZ se lee `doc.kml` o, si no está, el `.kml` más cercano a la raíz. | Iconos, estilos por elemento, imágenes y enlaces a otros archivos. Se toma un color por capa. |

- **Coordenadas.** Todo se convierte a WGS 84 con siete decimales. Si el archivo no declara su sistema o las coordenadas no encajan, el visor pide el código EPSG en lugar de adivinarlo.
- **Alturas.** Se guardan como vienen en el archivo y el mapa dibuja las capas sobre el suelo. No se comprueba ni se convierte su referencia vertical.
- **Geometrías inválidas.** Se reparan. Las que no tienen arreglo se omiten. El resultado muestra cuántas hubo de cada una.
- **Límites.** 25 MB por archivo, 100 MB al descomprimirlo, 50 capas y 60 s de conversión. Las importaciones se convierten de una en una.
- **Orden.** La primera capa de la lista se dibuja encima. Los marcadores siempre quedan sobre las áreas.
- **Original.** Se guarda en la tabla `imports` y se borra al eliminar la última de sus capas.

La conversión está en `apps/api/src/convert.py`, en un proceso aparte, sin red ni credenciales del servidor.

## Consultar el mapa

- **Paneles.** Desde 1100 px de ancho quedan acoplados a los lados, como en `arcgis_qOLS`. Por debajo se abre uno a la vez sobre el mapa.
- **Layers.** Enciende y apaga capas y muestra su leyenda. Estos cambios solo afectan a tu vista: al recargar vuelve lo guardado en el proyecto. Admin ve además el peso y los tiempos de cada capa.
- **Ficha.** Al pulsar un elemento se resalta y se abre con todos sus atributos, tal como vienen en los datos. Si hay varios en ese punto, se listan hasta 20. Se cierra con **Escape**. El HTML de las descripciones KML se muestra como texto y nunca se ejecuta.
- **Inclinación en 3D.** Arrastra con el botón derecho, con Ctrl + botón izquierdo o con dos dedos para inclinar y girar, como en `arcgis_qOLS`. También sirve el botón central. **Ver desde arriba** quita la inclinación sin cambiar de lugar. Con un token de Cesium ion, 3D muestra el relieve y el botón **Edificios 3D** añade los de OpenStreetMap. Sin token, el terreno es plano. **Usar vista actual** guarda el lugar visto desde arriba, no la inclinación.
- **Buscar.** El buscador de **Layers** revisa los nombres y atributos de las capas encendidas, sin distinguir tildes ni mayúsculas. Al elegir un resultado, el mapa lo encuadra y abre su ficha. Muestra hasta 50.
- **Regla.** Mide por el suelo la distancia entre los puntos que pulses, en metros o kilómetros y en millas náuticas, en 2D y 3D. Se cierra con **Escape**.
- **Eliminar proyecto.** En **Proyecto**, Admin y quien lo creó pueden borrarlo, con confirmación. Se borran sus capas, los archivos originales y los accesos. No se puede deshacer.
- **Colores según un atributo.** En **Proyecto → Capas**, cada capa usa un color o uno por cada valor de un atributo, hasta 20 valores. El resto usa el color general. El número `5` y el texto `"5"` cuentan como el mismo valor. Los atributos con textos de más de 200 caracteres no se ofrecen.
- **Leyenda.** Cada valor puede llevar un texto propio, por ejemplo «Prohibida» en lugar de `P`.
- **Iconos.** Los marcadores de una capa pueden mostrar un símbolo de la lista. Son de [Lucide](https://lucide.dev/license), con licencia ISC.
- **Aviso.** Un proyecto puede mostrar un texto al abrirse, una vez por sesión en cada pestaña. Se vuelve a leer con el botón de información del mapa.
- **Contorno.** Los polígonos van sin contorno, con uno continuo o con uno discontinuo. En capas de más de 50 000 vértices la línea se simplifica con una tolerancia de 2 m para que cargue a tiempo. El relleno, la selección y los datos no cambian.

## Proyectos del piloto

Con la base en marcha, ejecuta `npm run db:seed:pilot` desde otra terminal. Descarga las fuentes y añade **Honduras Drone Map**, con sus nueve capas, y **Santa Rosa**. Si ya tienes los GeoJSON de origen, indica el directorio absoluto:

```sh
npm run db:seed:pilot -- /ruta/a/los/geojson
```

Solo añade los proyectos que falten y no modifica los existentes. Un Santa Rosa cargado antes de la Fase 5 se queda sin aviso ni icono; puedes ponerlos desde **Proyecto**. [Procedencia, comparación con el original y guion de la demo](planes/05-piloto-y-demo.md)

## Verificación

Las pruebas necesitan PostgreSQL en marcha. Crean y vacían su propia base, `web_viewer_map_test`, y no tocan la del visor.

```sh
npm test
npm run typecheck
npm run build
curl -fsS http://127.0.0.1:3005/api/health
```

Con la API local activa, puedes abrir también la compilación usando `npm exec -w @flyght7/viewer-web -- vite preview --port 4175`.

1. En **Santa Rosa**, desactiva el marcador y cambia de 2D a 3D y de vuelta a 2D. El área azul debe seguir en pantalla y el marcador debe continuar desactivado hasta que lo vuelvas a activar.
2. En **Honduras Drone Map**, mira Áreas Protegidas en **Layers**. El panel muestra el tamaño recibido, el tiempo de descarga y el tiempo desde la solicitud hasta el render. Las mediciones requieren entrar como Admin. Cambia de proyecto y vuelve tres veces para medir ambos casos con el mismo equipo. Registra la mediana, el navegador y si WebGL está usando la GPU o software.
3. Si Áreas Protegidas supera una mediana de 5 s hasta dibujarse, evalúa simplificarla según el nivel de zoom.

La API de esta fase solo está prevista para uso local y escucha en loopback. Antes de publicarla detrás de Nginx (Fase 6) hay que definir `VIEWER_ORIGIN` y `trust proxy`; sin este último, el límite de intentos de inicio de sesión por dirección cuenta a todas las personas juntas. Nginx deberá permitir cuerpos de 25 MB en la ruta de importación y el servidor necesitará `python3-gdal`.

### Estado de la verificación

Verificado con PostgreSQL 17 en Docker, Chrome 159 en Linux y WebGL por GPU (NVIDIA RTX 3050 Laptop vía ANGLE). Tipado, pruebas (30 de la API y 8 de la interfaz) y compilación correctos. `/api/health` responde con la base en estado `ok`.

- **Santa Rosa:** el área azul y el marcador se dibujan en su posición. Al mover el mapa, apagar el marcador y cambiar entre 2D y 3D, se conservan la vista y las capas. La primera versión volvía al encuadre del proyecto al pasar de 2D a 3D; se corrigió en la Fase 2.
- **Prueba de carga (Áreas Protegidas):** 6612,7 kB. La API la entrega en unos 0,05 s y el navegador reporta una descarga de 0,1 s. Tres mediciones de solicitud a render: 2 s, 1,4 s y 1,3 s. Mediana de 1,4 s, por debajo del umbral de 5 s, así que no hace falta simplificación por zoom por ahora.
- **Muestra:** 238 de 254 geometrías válidas; 16 omitidas por GDAL.

Pendiente de repetir con un mapa base más pesado o desde un VPS: las cifras son locales y con la capa ya en caché del sistema.

**Fase 2.** Las pruebas cubren cada ruta como anónimo, Admin, WebEditor y Viewer con y sin acceso, además de sesión vencida, cuenta desactivada, cambio de rol, último Admin, límite de intentos y origen ajeno. En Chrome se recorrió el flujo completo: Admin crea las cuentas, WebEditor crea y comparte un proyecto, y Viewer lo abre y deja de verlo al retirarle el acceso. Los paneles se revisaron a 1916, 520, 390 y 320 px de ancho.

**Fase 3.** El polígono del Shapefile coincide con el del GeoJSON a siete decimales y conserva sus atributos y tildes. El KML conserva sus tres alturas. El GeoJSON de `arcgis_qOLS` en EPSG:3116 cae sobre la pista de El Dorado. Las nueve capas de Honduras Drone Map se importaron completas: 1 010 elementos, con las 18 geometrías inválidas reparadas y ninguna omitida. Las pruebas cubren además archivos dañados o incompletos, ZIP con rutas peligrosas o demasiado grandes, importaciones simultáneas y permisos.

El recorrido visual se hizo en Chrome 159 sin ventana, con la GPU NVIDIA, a 1400 y 360 px de ancho. Medianas de tres cargas locales de Áreas Protegidas completa (254 elementos, 10,1 MB):

- Sin contorno: 2,5 s.
- Con contorno discontinuo: 4,8 s, cerca del límite de 5 s. Por eso el contorno de los polígonos es opcional.
- Las nueve capas a la vez, con ese contorno: 4,7 s en una sola carga. Conviene repetirla en la VPS.

**Fase 4.** En doce puntos de Honduras Drone Map se comparó la ficha con una consulta espacial hecha aparte con GDAL, en 2D y 3D: aparecen todos los elementos esperados, con los mismos atributos. Solo en un punto sale uno más, una zona a 2,4 px, dentro de la tolerancia de 5 px al pulsar. Las zonas P, R y D y los radios de 1, 3 y 5 km usan los colores del mapa original. Con una cuenta Viewer, apagar capas no envía cambios a la API y al recargar vuelve lo guardado. La interfaz se revisó a 1400, 1100, 1099, 768, 390 y 320 px.

Medianas locales hasta dibujarse, en Chrome 159 sin ventana con la GPU NVIDIA:

- Áreas Protegidas sin contorno: 2,6 s. Con 19 colores por categoría: 2,7 s.
- Áreas Protegidas con contorno: 4,1 s (4,8 s antes de simplificar la línea).
- Las nueve capas a la vez: 3 s sin contorno en Áreas Protegidas y 4,2 s con él.

**Fase 5.** Los dos proyectos del piloto se compararon con sus fuentes y con el mapa original, y la demo se recorrió completa con las tres cuentas. Medianas de cinco cargas de Honduras Drone Map con contorno continuo: 4,1 s con las siete capas iniciales y 4,2 s con las nueve. Se corrigió un fallo anterior: al apagar y encender una capa de marcadores, no reaparecían hasta mover el mapa. [Detalle](planes/05-piloto-y-demo.md)

## Despliegue

La instalación en la VPS y cómo publicar una versión están en [`deploy/README.md`](deploy/README.md). `npm run build` falla si el resultado contiene un token ajeno, un valor privado de `.env` o mapas de código.

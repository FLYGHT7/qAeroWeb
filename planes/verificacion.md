# Estado de la verificación

Mediciones y recorridos de las fases 1 a 5. Estaban en el README hasta la fase 6.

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

**Fase 5.** Los dos proyectos del piloto se compararon con sus fuentes y con el mapa original, y la demo se recorrió completa con las tres cuentas. Medianas de cinco cargas de Honduras Drone Map con contorno continuo: 4,1 s con las siete capas iniciales y 4,2 s con las nueve. Se corrigió un fallo anterior: al apagar y encender una capa de marcadores, no reaparecían hasta mover el mapa. [Detalle](05-piloto-y-demo.md)


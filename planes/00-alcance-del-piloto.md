# Fase 0 · Alcance del piloto de FLYGHT7

El piloto reúne dos proyectos del mismo visor. El primero recrea las capas, el encuadre y la simbología de Honduras Drone Map. El segundo muestra el área azul de Santa Rosa, Cortés, con su marcador. Admin y WebEditor pueden crear proyectos y compartirlos con cuentas Viewer. Viewer inicia sesión y consulta sus proyectos autorizados en 2D y 3D, con los controles de capas a la derecha.

## Inventario de Honduras Drone Map

El HTML publicado carga nueve archivos GeoJSON. El 18 de diciembre de 2026 se descargaron los nueve y se leyeron 1 010 elementos con CRS84 declarado, en orden longitud y latitud. Los archivos descargados ocupan 12,71 MB en conjunto. El mapa original empieza centrado en latitud 15,292 y longitud −86,291, con zoom 8 en Leaflet. Se usará como referencia visual para el encuadre inicial del proyecto. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)

| Capa | Datos | Atributos y estilo del original |
| --- | --- | --- |
| MOD Aeropuertos y Helipuertos | 72 puntos · [airportsMOD.geojson](https://flyght7.com/hondurasdronemap/data/airportsMOD.geojson) | `Nombre`, `Cod_OACI`, `Tipo`, `Operacion`. Icono de aeropuerto. Figura en el selector. El HTML activa inicialmente la capa AIP de puntos. |
| MOD Áreas alrededor de Aeropuertos y Helipuertos | 72 multipolígonos · [areas_airportsMOD.geojson](https://flyght7.com/hondurasdronemap/data/areas_airportsMOD.geojson) | `Nombre`, `radio_km` numérico. Contorno discontinuo. 5 km magenta, 3 km azul y 1 km rojo oscuro. |
| AIP Aeropuertos y Helipuertos | 156 puntos · [airports.geojson](https://flyght7.com/hondurasdronemap/data/airports.geojson) | `AirportNam`, `Departamen`, `TYPE`. Icono de aeropuerto. |
| AIP Áreas alrededor de Aeropuertos y Helipuertos | 156 multipolígonos · [areas_airports.geojson](https://flyght7.com/hondurasdronemap/data/areas_airports.geojson) | `AirportNam`, `buffer_rad` como texto. Contorno discontinuo. 5 km magenta, 3 km azul y 1 km rojo oscuro. |
| Zonas Protegidas, Restringidas y Peligrosas | 14 polígonos · [zprd.geojson](https://flyght7.com/hondurasdronemap/data/zprd.geojson) | `area_id`, `area_name`, `lower_limit`, `upper_limit`. `type_area` asigna rojo para P, naranja para R y amarillo para D. |
| Áreas Protegidas | 254 multipolígonos · [areas_protegidas.geojson](https://flyght7.com/hondurasdronemap/data/areas_protegidas.geojson) | `nombre`, `categoria`, `inst_legal`, `sector`, `sub_zona`. Verde. |
| Centrales Hidroeléctricas | 260 puntos · [hidroelectrica.geojson](https://flyght7.com/hondurasdronemap/data/hidroelectrica.geojson) | `Proyecto`, `Empresa`, `Capacidad`, `Estado`. Icono hidroeléctrico. |
| Energía Térmica | 19 puntos · [termicas.geojson](https://flyght7.com/hondurasdronemap/data/termicas.geojson) | `Proyecto`, `Empresa`, `Capacidad`, `Estado`. Icono de central térmica. |
| Energía Eólica | 7 puntos · [eolica.geojson](https://flyght7.com/hondurasdronemap/data/eolica.geojson) | `Proyecto`, `Departamen`, `Estado`. Icono de aerogenerador. |

- **Validación preliminar.** GDAL marcó 16 geometrías de Áreas Protegidas y 2 de Zonas Protegidas, Restringidas y Peligrosas como inválidas. En la fase de importación se probará cómo informar y tratar esos elementos conservando los archivos de origen. Áreas Protegidas, con 10,94 MB, será la muestra de carga para la prueba cartográfica.
- **Procedencia y aviso.** Mantener en la reproducción el aviso del mapa original, que lo presenta como material de investigación de FLYGHT7 y la UNAH y remite a la AHAC para la información oficial. Registrar la procedencia y versión de los datos que se usen en el piloto. [Aviso del mapa original](https://flyght7.com/hondurasdronemap/map.html) · [Artículo del prototipo publicado por la UNAH](https://revistas.unah.edu.hn/index.php/CE/article/download/239/211/417)
- **Archivos fuente.** Las nueve copias de trabajo se descargaron para el inventario. Los enlaces de la tabla permiten volver a obtenerlas. Las muestras del directorio `muestras/` son ficticias y se pueden usar para desarrollar y demostrar la importación.

## Segundo proyecto · Santa Rosa

El círculo azul de la captura coincide con el área de 3 km de **Santa Rosa**, en Cortés. La capa del original la identifica con `AirportNam = "SANTA ROSA"`, `gid = 131` y `buffer_rad = "3"`. El mismo `gid` identifica su marcador en la capa AIP de puntos. Su separación respecto al centro del círculo magenta de Ramón Villeda Morales es de unos 10,43 km hacia el este y 1,84 km hacia el norte, lo que coincide con la posición relativa de la captura. [Área AIP](https://flyght7.com/hondurasdronemap/data/areas_airports.geojson) · [Puntos AIP](https://flyght7.com/hondurasdronemap/data/airports.geojson)

Crear el proyecto **Santa Rosa** con el área azul `#00A2FF` de contorno discontinuo y el marcador correspondiente como dos capas que se pueden alternar por separado. Usar el polígono de origen y encuadrar el proyecto alrededor de Santa Rosa. El círculo magenta de la captura queda en el proyecto general de Honduras Drone Map.

## Muestras de importación

| Archivo | Qué comprueba |
| --- | --- |
| [demo.geojson](../muestras/demo.geojson) | Una colección en longitud y latitud con un polígono y un punto con Z. Comprueba geometrías mixtas, atributos y texto con tilde. |
| [demo.kml](../muestras/demo.kml) | Una línea con tres alturas y un estilo declarado. Permite comprobar la posición horizontal y el tratamiento de la altura al cambiar entre 2D y 3D. |
| [demo-epsg32616.zip](../muestras/demo-epsg32616.zip) | El mismo polígono del GeoJSON, proyectado a WGS 84 / UTM zona 16N. Incluye `.shp`, `.shx`, `.dbf`, `.prj` y `.cpg`. Al reproyectarlo debe coincidir con el polígono de referencia y conservar `codigo`, `nombre` y `radio_km`. |

Los tres archivos se abrieron con GDAL. La reproyección del Shapefile coincide con los vértices del GeoJSON a siete decimales y conserva sus atributos y tildes. GDAL también leyó las tres alturas del KML. Para probar la importación con datos reales se pueden usar primero las áreas de aeropuertos y luego la capa de Áreas Protegidas.

## Acceso por proyecto

El visor requiere iniciar sesión. Una cuenta Viewer recibe acceso de lectura a cada proyecto mediante un permiso concedido por Admin o WebEditor.

| Rol | Acceso |
| --- | --- |
| Admin | Crear y editar cualquier proyecto. Administrar usuarios y roles. Conceder y retirar acceso de Viewer a cualquier proyecto. |
| WebEditor | Crear proyectos, importar archivos y editar capas en sus proyectos o en los que se le asignen. Conceder y retirar acceso de Viewer en esos proyectos. |
| Viewer | Consultar los proyectos compartidos con su cuenta. Cambiar vista y visibilidad de capas durante su sesión. |

Para el piloto, conceder acceso a una cuenta Viewer habilita la consulta de ese proyecto. El listado, el mapa y sus datos de capa aplican el mismo permiso. Admin y WebEditor gestionan el acceso desde las acciones del proyecto.

## Interfaz y recorrido de la demo

La referencia de diseño es `arcgis_qOLS`. Se conservan la barra redondeada, los paneles oscuros translúcidos, el acento azul, la tipografía y los controles sobre el mapa. En escritorio, **Layers** se acopla a la derecha y se puede cerrar. Por debajo de 1 100 px, se superpone al mapa y se puede cerrar sin perder la selección de capas. Si hay dos paneles, se abre uno a la vez, como en `arcgis_qOLS`. La barra ofrece acceso al proyecto y al panel. El selector 2D/3D mantiene el encuadre general y las capas visibles al cambiar de modo.

1. Admin y WebEditor pueden crear proyectos. En la demo, WebEditor crea un proyecto de prueba y carga los tres archivos de `muestras/`. El polígono del Shapefile coincide con el del GeoJSON al activar ambos y los nombres conservan sus tildes.
2. WebEditor configura nombres, orden, estilo y visibilidad inicial y comparte el proyecto con una cuenta Viewer.
3. Con acceso concedido, Viewer inicia sesión y abre Honduras Drone Map y Santa Rosa de forma independiente. Alterna capas desde **Layers**, pasa de 2D a 3D y vuelve a 2D manteniendo su vista y selección. Sus cambios de visibilidad son locales a su vista.
4. En pantalla angosta, Viewer abre y cierra **Layers** y puede volver a usar el mapa con los mismos ajustes. En escritorio, el panel queda a la derecha junto al mapa.
5. Probar el proyecto con una cuenta Viewer autorizada, otra cuenta Viewer sin permiso y una sesión anónima. Las solicitudes al mapa y a sus capas requieren acceso, incluso por URL directa. Probar que los cambios de Viewer se limitan a su vista. Una importación inválida produce un mensaje que indica qué corregir.

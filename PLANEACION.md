# FLYGHT7 · Visor web de mapas

Lista de trabajo por fases para `web_viewer_map`, complemento de `arcgis_qOLS`. El visor permitirá preparar proyectos cartográficos a partir de archivos geoespaciales y consultarlos en 2D y 3D. Cada fase tendrá su propio plan cuando toque implementarla.

## Alcance del visor

- **Interfaz de `arcgis_qOLS`.** Mantener el mapa a pantalla completa, la barra superior redondeada, los paneles oscuros plegables y el estilo de los controles. En el visor, el panel derecho se llama **Layers** y permite encender y apagar cada capa. La vista **Viewer** muestra los controles de consulta.
- **Proyectos.** Admin y WebEditor pueden crear proyectos. Cada proyecto guarda sus capas, orden, estilo, visibilidad inicial y encuadre. La misma aplicación debe servir para preparar mapas de distintos países y compartirlos con cuentas autorizadas por proyecto.
- **Importación.** La carga inicial contempla KML, Esri Shapefile y GeoJSON. Validar Shapefile empaquetado en ZIP como forma de subir juntos sus archivos. Los demás formatos se priorizarán con muestras y casos de uso concretos.
- **Piloto.** Recrear Honduras Drone Map y preparar un segundo proyecto centrado en Santa Rosa, Cortés, con el marcador y el área azul de 3 km de la captura. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)
- **Referencias de interacción cartográfica.** [ArcGIS Experience](https://experience.arcgis.com/experience/7edef7d4da9340139faee88a1b4f6c9f) · [ENAIRE Insignia](https://insignia.enaire.es/) · [Ayuda de Insignia sobre mapas y capas](https://insignia.enaire.es/ayuda/help.html)

## Roles

| Rol | Alcance inicial |
| --- | --- |
| Admin | Crear y administrar proyectos, gestionar usuarios y roles, y conceder o retirar el acceso de Viewer. |
| WebEditor | Crear proyectos, importar archivos, configurar capas y conceder o retirar acceso de Viewer en los proyectos que pueda editar. |
| Viewer | Iniciar sesión y consultar los proyectos que Admin o WebEditor le hayan compartido. Puede alternar 2D/3D y encender o apagar capas durante su sesión. |

## Arquitectura de partida

| Componente | Base de trabajo |
| --- | --- |
| Web | React, TypeScript y Vite. Probar Cesium primero por su uso en `arcgis_qOLS` y comprobar la visualización en ambos modos con las capas del piloto. Revisar qué estilos y componentes propios se pueden reutilizar. |
| API | Node.js y TypeScript. La API en el mismo origen maneja sesiones, permisos por proyecto, importaciones y entrega de capas. El servidor aplica permisos tanto al mapa como a sus datos. |
| Datos | PostgreSQL con base, rol y migraciones propios. Guardar cuentas, proyectos, configuración de capas y metadatos de importación. Definir dónde conservar originales y geometrías normalizadas. Evaluar PostGIS según el volumen y las consultas espaciales requeridas. |
| Integración | `arcgis_qOLS` conserva el cálculo de superficies. Probar su exportación GeoJSON como una entrada más y verificar la transformación del CRS proyectado y el tratamiento de las alturas. |
| Producción | VPS Linux de FLYGHT7 con Nginx, HTTPS y servicio Node administrado por systemd, siguiendo el esquema operativo de los proyectos existentes. |

## Fase 0 · Alcance del piloto

[Documento de la fase](planes/00-alcance-del-piloto.md)

- [x] Localizar e inventariar las nueve capas publicadas de Honduras Drone Map, sus atributos, simbología y aviso original.
- [x] Preparar y verificar ejemplos de KML, Shapefile y GeoJSON, incluida una capa en un CRS proyectado.
- [x] Documentar el recorrido mínimo de la demo y el comportamiento de la UI de `arcgis_qOLS` en escritorio y pantallas angostas.
- [x] Identificar el área azul de Santa Rosa y su marcador en las capas AIP del mapa original.
- [x] Definir acceso con cuenta y permiso por proyecto concedido por Admin o WebEditor.

## Fase 1 · Base técnica y prueba cartográfica

[Arranque y verificación local](README.md)

- [x] Implementar el arranque local de la web, API y PostgreSQL con migraciones y datos de prueba.
- [x] Implementar el visor de prueba con Cesium 2D y 3D, satélite y calles, y carga de capas con medición.
- [x] Definir cómo guardar originales, geometrías y estilos, y cómo entregar capas por proyecto.
- [x] Verificar el arranque sobre PostgreSQL y medir la posición, el cambio de vista y los tiempos de carga en Chrome. Resultados en el README.

## Fase 2 · Cuentas, roles y proyectos

[Cuentas, permisos y verificación](README.md)

- [x] Implementar sesiones y permisos de Admin, WebEditor y Viewer con comprobaciones en la API.
- [x] Permitir que Admin y WebEditor creen proyectos y configuren su nombre, encuadre, capas y visibilidad inicial.
- [x] Permitir que Admin y WebEditor compartan un proyecto con una cuenta Viewer según sus permisos. Verificar el acceso por proyecto, por URL directa y a los datos de sus capas.

Los proyectos nuevos nacen sin capas. El orden, el nombre y el estilo de las capas se configuran en la Fase 3.

## Fase 3 · Importación y edición de capas

[Formatos, límites y verificación](README.md)

- [x] Importar KML, Esri Shapefile y GeoJSON a un proyecto. Mostrar qué capas se crearon y dar errores accionables para datos inválidos, archivos incompletos o límites excedidos.
- [x] Normalizar geometrías conservando atributos y documentar qué se admite de la simbología, del CRS y de la referencia vertical. Comprobar el resultado con las muestras de origen.
- [x] Permitir que Admin y WebEditor ajusten el nombre, orden, estilo y visibilidad inicial de cada capa.

## Fase 4 · Interfaz de consulta

- [x] Adaptar la UI de `arcgis_qOLS` al visor. Mantener el mapa como área central y usar **Layers** en el panel derecho plegable.
- [x] Mostrar el selector 2D/3D y conservar el área de interés y las capas encendidas al cambiar de modo.
- [x] Permitir encender y apagar capas independientemente. Verificar que un ajuste de Viewer afecta su propia vista y conserva la configuración guardada del proyecto.
- [x] Revisar el comportamiento de la barra, el mapa y el panel en escritorio y pantallas angostas.
- [x] Colorear capas según un atributo, con leyenda, y mostrar los atributos del elemento pulsado.

[Uso y verificación](README.md)

Áreas Protegidas trae tildes dañadas desde su fuente («Islas de la Bahoa»); corregirlas exige una fuente mejor.

## Fase 5 · Piloto y demo

- [x] Configurar Honduras Drone Map y Santa Rosa como proyectos independientes dentro de la misma aplicación.
- [x] Comparar encuadre, geometría, atributos y simbología con las fuentes. Verificar que se muestran los avisos aplicables del mapa original. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)
- [x] Demostrar el flujo completo. Admin o WebEditor crea un proyecto, importa los tres formatos iniciales y da acceso a una cuenta Viewer. Viewer inicia sesión, abre un proyecto compartido, cambia entre 2D y 3D y alterna capas desde **Layers**.
- [x] Probar una importación inválida, un intento de edición como Viewer y un acceso directo a datos sin permiso. Registrar los ajustes pendientes para uso real.
- [x] Inclinar y girar la vista 3D con los mismos gestos que `arcgis_qOLS`, y volver a verla desde arriba.

[Procedencia, comparación, guion de la demo y pendientes](planes/05-piloto-y-demo.md)

## Fase 6 · Publicación y despliegue

- [x] Permitir eliminar proyectos desde la interfaz, con confirmación.
- [ ] Confirmar el repositorio de destino en FLYGHT7 y subir el código cuando exista una demo útil o una versión terminada. Usar únicamente la cuenta del usuario y su identidad como autor, sin coautoría.
- [ ] Completar las pruebas de acceso compartido, permisos y rendimiento con el volumen acordado. Documentar el arranque local y cómo crear y compartir un proyecto.
- [ ] Preparar dominio, servicio y base PostgreSQL del visor en la VPS. Verificar HTTPS, migraciones y el recorrido principal después del despliegue.
- [ ] Comprobar el respaldo y la restauración de PostgreSQL y la vuelta a la versión anterior de la aplicación.

## Fase 7 · Operación

- [ ] Definir quién actualiza los mapas y quién revisa el servicio, los registros y los respaldos.
- [ ] Incorporar mapas de otros países mediante nuevos proyectos y priorizar los formatos adicionales según su uso.

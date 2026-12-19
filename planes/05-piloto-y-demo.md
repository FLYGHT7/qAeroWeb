# Fase 5 · Piloto y demo

El piloto tiene dos proyectos, **Honduras Drone Map** y **Santa Rosa**. Se cargan con `npm run db:seed:pilot`, que descarga las fuentes del [mapa original](https://flyght7.com/hondurasdronemap/map.html) y las pasa por el mismo conversor que las importaciones. La configuración está en `apps/api/src/pilot.ts`.

## Procedencia de los datos

Las nueve fuentes están en `https://flyght7.com/hondurasdronemap/data/`. El 19 de diciembre de 2026 seguían iguales a las inventariadas el día 18. El comando compara su huella SHA-256 y avisa si alguna cambia. «Publicada» es la fecha que da el servidor, no la de los datos.

| Archivo | Elementos | Bytes | Publicada | SHA-256 (inicio) |
| --- | --- | --- | --- | --- |
| `airportsMOD.geojson` | 72 | 20 771 | 2021-04-06 | `0d56e5dcfbd9` |
| `areas_airportsMOD.geojson` | 72 | 299 706 | 2021-04-06 | `34c1775d5ebb` |
| `airports.geojson` | 156 | 66 675 | 2020-11-03 | `ebc5e071dda0` |
| `areas_airports.geojson` | 156 | 1 075 989 | 2020-11-03 | `031ef2125b44` |
| `zprd.geojson` | 14 | 219 129 | 2020-11-03 | `7a539c5232fe` |
| `areas_protegidas.geojson` | 254 | 10 937 393 | 2020-11-03 | `dd18b99791e4` |
| `hidroelectrica.geojson` | 260 | 84 381 | 2020-11-03 | `f4e67885c8d5` |
| `termicas.geojson` | 19 | 4 811 | 2020-11-03 | `439ac9d42d9d` |
| `eolica.geojson` | 7 | 1 639 | 2020-11-03 | `fd735413d4c1` |

Los datos aeronáuticos tienen entre cinco y seis años. El aviso del proyecto remite a la AHAC para la información oficial.

## Comparación con el original

- **Datos.** 1 010 elementos, todos con los mismos atributos. 992 conservan su geometría, con una diferencia máxima de 5 × 10⁻⁸ grados (unos 5 mm) por el redondeo. Las 18 inválidas se repararon y su área difiere como mucho en un 0,00003 % de la que se obtiene al reparar la fuente.
- **Santa Rosa.** El área y el marcador son idénticos a la fuente.
- **Encuadre.** Coincide con el original en un mapa de 1400 × 850 px.
- **Capas.** Mismos nombres, orden, colores y contornos, y las mismas siete encendidas al abrir. Se compararon capturas de cada capa.

Diferencias:

- La capa de zonas se llama «Prohibidas, Restringidas y Peligrosas». El original dice «Protegidas», aunque su código la describe como *Prohibited*.
- El aviso conserva su contenido, con las erratas corregidas y el nombre oficial de la AHAC: Agencia Hondureña de **Aeronáutica** Civil.
- Los marcadores usan iconos de Lucide. El crédito a la UNAH va en el texto del aviso, sin logos.
- Las líneas tienen 2 px y son opacas. En el original las de las zonas miden 1 px y todas son algo transparentes.
- El mapa en 2D usa otra proyección, así que las formas se ven un 3,5 % más anchas respecto a su altura que en el original.
- El mapa base es Satélite o Calles. El original abre con uno oscuro de CARTO que el 19 de diciembre de 2026 mostraba «API KEY REQUIRED» sobre todo el mapa.
- No incluye la regla, la ubicación del usuario ni la carga temporal de archivos locales.

## Guion de la demo

Antes: carga el piloto y crea el Admin (ver `README.md`). Ten a mano los archivos de `muestras/`.

1. **Admin** crea en **Cuenta → Usuarios** una cuenta WebEditor y una Viewer, y comparte con Viewer los dos proyectos del piloto.
2. **WebEditor** crea un proyecto con **Nuevo** e importa `demo.geojson`, `demo-epsg32616.zip` y `demo.kml`. El polígono del ZIP cae sobre el del GeoJSON.
3. Con **Ir a la capa** encuadra los datos. Guarda la vista, escribe un aviso, y cambia nombre, color por `nombre`, contorno, icono y orden de una capa.
4. Intenta importar un ZIP sin `.dbf`. El mensaje dice qué archivo falta y no se crea ninguna capa.
5. Comparte el proyecto con Viewer por su correo.
6. **Viewer** inicia sesión, lee el aviso y abre los tres proyectos. Pulsa un aeropuerto para ver su ficha, apaga capas en **Layers** y cambia entre 2D y 3D. Al recargar vuelve lo guardado.
7. Cierra sesión. La dirección directa de una capa responde 401, y con otra cuenta sin permiso, 404.

El recorrido se probó completo en Chrome sobre una base desechable. Las cuentas se crearon por la API. También se comprobó que Viewer recibe 403 al editar, importar, eliminar o cambiar el aviso.

## Pendientes para uso real

- Eliminar proyectos desde la interfaz. Hoy no se puede.
- Elegir elementos del mapa con el teclado. Los paneles, los controles y el aviso sí se recorren con él.
- Una fuente de Áreas Protegidas con las tildes correctas.
- Confirmar la vigencia de los datos aeronáuticos y quién los actualiza.
- Repetir las mediciones en la VPS. Áreas Protegidas con contorno queda a menos de 1 s del límite de 5 s en un equipo con GPU.
- Permiso para usar el logo de la UNAH, si se quiere mostrar.

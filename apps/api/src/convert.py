"""Convierte un archivo importado a capas GeoJSON en WGS 84.

Uso: python3 -I convert.py <kml|shapefile|geojson> <archivo> <nombre> <carpeta de salida> [EPSG]

Escribe layer-N.json en la carpeta de salida y describe el resultado por la salida estándar.
Un problema del archivo se informa como {"error": ...} y termina con código 0.
"""

import io
import json
import math
import re
import resource
import sys
import xml.etree.ElementTree as ElementTree
import zipfile
import zlib
from pathlib import Path, PurePosixPath

MAX_UNPACKED = 100 * 1024 * 1024
MAX_LAYERS = 50
MISSING_GDAL = 3

try:
    from osgeo import gdal, ogr, osr
except ImportError as missing:
    print(missing, file=sys.stderr)
    sys.exit(MISSING_GDAL)


class ImportProblem(Exception):
    def __init__(self, message, needs_epsg=False):
        super().__init__(message)
        self.needs_epsg = needs_epsg


def spatial_reference(epsg):
    reference = osr.SpatialReference()
    try:
        reference.ImportFromEPSG(epsg)
    except RuntimeError:
        raise ImportProblem(f"No se reconoce el código EPSG:{epsg}.", needs_epsg=True)
    return reference


def crs_label(reference):
    code = reference.GetAuthorityCode(None)
    if not code:
        try:
            reference.AutoIdentifyEPSG()
            code = reference.GetAuthorityCode(None)
        except RuntimeError:
            pass
    return f"EPSG:{code}" if code else reference.GetName() or "Sin nombre"


# --- Lectores. Cada uno da (nombre, CRS, color, [(atributos, geometría OGR o None)]) ---

def geometry_from(data):
    if not isinstance(data, dict):
        return None
    try:
        return ogr.CreateGeometryFromJson(json.dumps(data))
    except (RuntimeError, ValueError):
        return None


def read_geojson(path, name, epsg, warnings):
    def reject(value):
        raise ValueError(value)
    try:
        data = json.loads(path.read_bytes().decode("utf-8-sig"), parse_constant=reject)
    except UnicodeDecodeError:
        raise ImportProblem("El GeoJSON no está en UTF-8. Guárdalo con esa codificación y vuelve a subirlo.")
    except json.JSONDecodeError as error:
        raise ImportProblem(f"El GeoJSON está mal formado en la línea {error.lineno}, columna {error.colno}.")
    except (ValueError, RecursionError):
        raise ImportProblem("El GeoJSON contiene valores que no son válidos.")

    kind = data.get("type") if isinstance(data, dict) else None
    if kind == "FeatureCollection" and isinstance(data.get("features"), list):
        features = data["features"]
    elif kind == "Feature":
        features = [data]
    elif isinstance(kind, str) and geometry_from(data):
        features = [{"properties": {}, "geometry": data}]
    else:
        raise ImportProblem("El archivo no es un GeoJSON: falta una FeatureCollection, un Feature o una geometría.")

    declared = data.get("crs")
    if epsg:
        reference = spatial_reference(epsg)
    elif not declared:
        reference = spatial_reference(4326)
    else:
        # Solo nombres conocidos: el campo también admite enlaces, que no se siguen.
        properties = declared.get("properties") if isinstance(declared, dict) else None
        text = str(properties.get("name")) if isinstance(properties, dict) else ""
        match = re.fullmatch(r"(?:urn:ogc:def:crs:)?EPSG:(?:[\d.]*:)?(\d{4,6})", text, re.IGNORECASE)
        if match:
            reference = spatial_reference(int(match[1]))
        elif re.fullmatch(r"(?:urn:ogc:def:crs:)?OGC:(?:[\d.]*:)?CRS84h?", text, re.IGNORECASE):
            reference = spatial_reference(4326)
        else:
            raise ImportProblem(
                "El GeoJSON declara un sistema de coordenadas que no se reconoce. Indica su código EPSG.", needs_epsg=True)

    def rows():
        for feature in features:
            feature = feature if isinstance(feature, dict) else {}
            properties = feature.get("properties")
            yield properties if isinstance(properties, dict) else {}, geometry_from(feature.get("geometry"))
    title = data.get("name")
    yield title if isinstance(title, str) else name, reference, None, rows()


def local(element):
    return element.tag.rsplit("}", 1)[-1] if isinstance(element.tag, str) else ""


def children(element, *names):
    return [child for child in element if local(child) in names]


def text_of(element, name):
    found = children(element, name)
    return (found[0].text or "").strip() if found else ""


def kml_positions(element):
    positions = []
    for entry in text_of(element, "coordinates").split():
        numbers = [float(value) for value in entry.split(",") if value]
        if len(numbers) not in (2, 3) or not all(map(math.isfinite, numbers)):
            raise ValueError(entry)
        positions.append(numbers)
    return positions


def kml_geometry(element):
    kind = local(element)
    if kind == "Point":
        return {"type": "Point", "coordinates": kml_positions(element)[0]}
    if kind in ("LineString", "LinearRing"):
        return {"type": "LineString", "coordinates": kml_positions(element)}
    if kind == "Polygon":
        rings = children(element, "outerBoundaryIs") + children(element, "innerBoundaryIs")
        return {"type": "Polygon", "coordinates": [
            kml_positions(ring) for boundary in rings for ring in children(boundary, "LinearRing")]}
    if kind == "MultiGeometry":
        parts = [kml_geometry(part) for part in children(element, *KML_GEOMETRIES)]
        kinds = {part["type"] for part in parts}
        if len(kinds) == 1 and kinds <= {"Point", "LineString", "Polygon"}:
            return {"type": f"Multi{kinds.pop()}", "coordinates": [part["coordinates"] for part in parts]}
        return {"type": "GeometryCollection", "geometries": parts}
    raise ValueError(kind)


KML_GEOMETRIES = ("Point", "LineString", "LinearRing", "Polygon", "MultiGeometry")


def kml_row(placemark):
    properties = {}
    for field in ("name", "description"):
        if value := text_of(placemark, field):
            properties[field] = value
    for extended in children(placemark, "ExtendedData"):
        for data in children(extended, "Data"):
            properties[data.get("name", "")] = text_of(data, "value")
        for schema in children(extended, "SchemaData"):
            for data in children(schema, "SimpleData"):
                properties[data.get("name", "")] = (data.text or "").strip()
    geometry = None
    try:
        for element in children(placemark, *KML_GEOMETRIES)[:1]:
            geometry = geometry_from(kml_geometry(element))
    except (ValueError, IndexError, RecursionError):
        pass
    return properties, geometry


def kml_color(style):
    # KML escribe los colores como alfa, azul, verde, rojo.
    for part in children(style, "PolyStyle", "LineStyle", "IconStyle"):
        match = re.fullmatch(r"#?[0-9a-f]{2}([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})", text_of(part, "color"), re.IGNORECASE)
        if match:
            return f"#{match[3]}{match[2]}{match[1]}".lower()
    return None


def open_kml(path):
    """Un KMZ es un ZIP con un KML dentro. Google Earth lo llama doc.kml; si no está, vale el primero más cercano a la raíz."""
    if not zipfile.is_zipfile(path):
        return path
    try:
        with zipfile.ZipFile(path) as archive:
            entries = [entry for entry in archive.infolist() if entry.filename.lower().endswith(".kml")
                       and "__MACOSX" not in entry.filename and not entry.is_dir()]
            if not entries:
                raise ImportProblem("El KMZ no contiene ningún archivo .kml.")
            entry = min(entries, key=lambda entry: (entry.filename.lower() != "doc.kml", entry.filename.count("/")))
            if entry.file_size > MAX_UNPACKED:
                raise ImportProblem("El contenido del KMZ supera 100 MB. Divide o simplifica la capa.")
            return io.BytesIO(archive.read(entry))
    except (RuntimeError, NotImplementedError):
        raise ImportProblem("El KMZ tiene contraseña o usa una compresión que no se admite.")
    except (zipfile.BadZipFile, zlib.error, EOFError, OSError, ValueError) as error:
        print(error, file=sys.stderr)
        raise ImportProblem("El KMZ está dañado. Vuelve a exportarlo.")


def read_kml(path, name, epsg, warnings):
    source = open_kml(path)
    try:
        root = ElementTree.parse(source).getroot()
    except ElementTree.ParseError as error:
        line, column = error.position
        raise ImportProblem(f"El KML está mal formado en la línea {line}, columna {column + 1}.")
    except (LookupError, ValueError):
        raise ImportProblem("No se reconoce la codificación del KML. Guárdalo en UTF-8 y vuelve a subirlo.")
    if local(root) != "kml":
        raise ImportProblem("El archivo no es un KML.")

    styles = {}
    maps = {}
    folders = []
    ignored = set()
    for element in root.iter():
        kind = local(element)
        if kind == "Style" and element.get("id"):
            styles[element.get("id")] = element
        elif kind == "StyleMap" and element.get("id"):
            for pair in children(element, "Pair"):
                if text_of(pair, "key") == "normal":
                    maps[element.get("id")] = text_of(pair, "styleUrl").lstrip("#")
        elif kind in ("NetworkLink", "GroundOverlay", "ScreenOverlay", "PhotoOverlay"):
            ignored.add(kind)
        if kind in ("kml", "Document", "Folder") and children(element, "Placemark"):
            folders.append(element)
    if ignored:
        warnings.append(f"No se importan los enlaces ni las imágenes del KML ({', '.join(sorted(ignored))}).")

    def color_of(placemark):
        for style in children(placemark, "Style"):
            return kml_color(style)
        reference = text_of(placemark, "styleUrl").lstrip("#")
        style = styles.get(maps.get(reference, reference))
        return kml_color(style) if style is not None else None

    for folder in folders:
        placemarks = children(folder, "Placemark")
        color = next(filter(None, map(color_of, placemarks)), None)
        yield text_of(folder, "name") or name, spatial_reference(4326), color, map(kml_row, placemarks)


def unpack_shapefiles(path, folder):
    """Extrae solo las partes conocidas de cada Shapefile, con nombres propios."""
    try:
        archive = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ImportProblem("El archivo no es un ZIP válido.")
    with archive:
        entries = [entry for entry in archive.infolist() if not entry.is_dir()]
        for entry in entries:
            parts = PurePosixPath(entry.filename.replace("\\", "/"))
            if parts.is_absolute() or ".." in parts.parts or re.match(r"[A-Za-z]:", entry.filename):
                raise ImportProblem("El ZIP contiene rutas que salen de su carpeta. Vuelve a comprimir solo los archivos.")
        if sum(entry.file_size for entry in entries) > MAX_UNPACKED:
            raise ImportProblem("El contenido del ZIP supera 100 MB. Divide o simplifica la capa.")

        files = {}
        for entry in entries:
            file = PurePosixPath(entry.filename.replace("\\", "/"))
            if "__MACOSX" not in file.parts and not file.name.startswith("."):
                files[str(file.with_suffix("")).lower(), file.suffix.lower()] = entry
        sources = [(stem, PurePosixPath(entry.filename.replace("\\", "/")).stem)
                   for (stem, suffix), entry in files.items() if suffix == ".shp"]
        if not sources:
            raise ImportProblem("El ZIP no contiene ningún archivo .shp.")
        for index, (stem, title) in enumerate(sources):
            missing = [suffix for suffix in (".shx", ".dbf") if (stem, suffix) not in files]
            if missing:
                raise ImportProblem(f"Falta {' y '.join(title + suffix for suffix in missing)} en el ZIP.")
            for suffix in (".shp", ".shx", ".dbf", ".prj", ".cpg"):
                if entry := files.get((stem, suffix)):
                    try:
                        (folder / f"source-{index}{suffix}").write_bytes(archive.read(entry))
                    except (RuntimeError, NotImplementedError):
                        raise ImportProblem("El ZIP tiene contraseña o usa una compresión que no se admite.")
                    except (zipfile.BadZipFile, EOFError, OSError, ValueError) as error:
                        print(error, file=sys.stderr)
                        raise ImportProblem("El ZIP está dañado. Vuelve a comprimir los archivos.")
            yield title, folder / f"source-{index}.shp", (stem, ".cpg") in files


def read_shapefile(path, name, epsg, warnings):
    for title, source, has_encoding in list(unpack_shapefiles(path, path.parent)):
        try:
            dataset = gdal.OpenEx(str(source), gdal.OF_VECTOR, allowed_drivers=["ESRI Shapefile"])
            layer = dataset.GetLayer(0)
        except RuntimeError as error:
            print(error, file=sys.stderr)
            raise ImportProblem(f"No se pudo abrir {title}.shp. El archivo está dañado.")
        reference = spatial_reference(epsg) if epsg else layer.GetSpatialRef()
        if reference is None:
            raise ImportProblem(
                f"{title} no trae un .prj con su sistema de coordenadas. Indica su código EPSG.", needs_epsg=True)
        if not has_encoding:
            warnings.append(f"{title} no trae un archivo .cpg. Revisa que las tildes se lean bien.")

        def rows():
            try:
                for feature in layer:
                    geometry = feature.GetGeometryRef()
                    yield json.loads(feature.ExportToJson())["properties"], geometry and geometry.Clone()
            except RuntimeError as error:
                print(error, file=sys.stderr)
                raise ImportProblem(f"{title} tiene registros dañados y no se pudo leer completo.")
        yield title, reference, None, rows()
        del layer, dataset


# --- Normalización ---

def same_kind(geometry, dimension):
    """Conserva las partes de la dimensión original: al reparar un polígono pueden sobrar líneas o puntos."""
    if geometry.GetGeometryName() != "GEOMETRYCOLLECTION":
        return geometry if geometry.GetDimension() == dimension else None
    parts = []
    for index in range(geometry.GetGeometryCount()):
        part = same_kind(geometry.GetGeometryRef(index), dimension)
        if part:
            parts += [part.GetGeometryRef(i) for i in range(part.GetGeometryCount())] \
                if part.GetGeometryName().startswith("MULTI") else [part]
    if not parts:
        return None
    multiple = ogr.Geometry((ogr.wkbMultiPoint, ogr.wkbMultiLineString, ogr.wkbMultiPolygon)[dimension])
    for part in parts:
        multiple.AddGeometry(part)
    return multiple


def normalize(geometry, transform):
    """Devuelve (geometría o None, si hubo que repararla)."""
    if geometry is None or geometry.IsEmpty():
        return None, False
    geometry = geometry.GetLinearGeometry()
    geometry.SetMeasured(False)
    geometry.CloseRings()
    repaired = not geometry.IsValid()
    if repaired:
        collection = geometry.GetGeometryName() == "GEOMETRYCOLLECTION"
        dimension = geometry.GetDimension()
        try:
            geometry = geometry.MakeValid()
        except RuntimeError:
            return None, False
        if geometry is not None and not collection:
            geometry = same_kind(geometry, dimension)
        if geometry is None or geometry.IsEmpty():
            return None, False
    if transform:
        geometry.Transform(transform)
    return geometry, repaired


def convert_layer(name, reference, rows, output, asked_epsg):
    target = spatial_reference(4326)
    for system in (reference, target):
        system.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    out_of_range = ImportProblem(
        f"Las coordenadas de {name} no corresponden a EPSG:{asked_epsg}. Revisa el código." if asked_epsg else
        f"Las coordenadas de {name} no son longitud y latitud. Indica el código EPSG en que están.", needs_epsg=True)
    try:
        transform = None if reference.IsSame(target) else osr.CoordinateTransformation(reference, target)
    except RuntimeError:
        raise ImportProblem(f"No se puede convertir el sistema de coordenadas de {name}. Indica su código EPSG.", needs_epsg=True)

    count = repaired = skipped = 0
    has_heights = False
    west = south = math.inf
    east = north = -math.inf
    size = 0
    with output.open("w", encoding="utf-8") as file:
        file.write('{"type":"FeatureCollection","features":[')
        for properties, source in rows:
            try:
                geometry, fixed = normalize(source, transform)
            except RuntimeError:
                raise out_of_range
            if geometry is None:
                skipped += 1
                continue
            left, right, bottom, top = geometry.GetEnvelope()
            if not (-180 <= left <= right <= 180 and -90 <= bottom <= top <= 90):
                raise out_of_range
            west, south, east, north = min(west, left), min(south, bottom), max(east, right), max(north, top)
            has_heights = has_heights or bool(geometry.Is3D())
            shape = json.loads(geometry.ExportToJson(options=["COORDINATE_PRECISION=7"]))
            text = json.dumps({"type": "Feature", "properties": properties, "geometry": shape},
                              ensure_ascii=False, separators=(",", ":"))
            size += len(text)
            if size > MAX_UNPACKED:
                raise ImportProblem(f"{name} es demasiado grande para el visor. Simplifica sus geometrías o divídela.")
            file.write("," + text if count else text)
            count += 1
            repaired += fixed
        file.write("]}")
    return {"features": count, "repaired": repaired, "skipped": skipped, "heights": has_heights,
            "bounds": [west, south, east, north]}


def convert(kind, path, name, folder, epsg):
    warnings = []
    layers = []
    systems = []
    read = {"geojson": read_geojson, "kml": read_kml, "shapefile": read_shapefile}[kind]
    for title, reference, color, rows in read(path, name, epsg, warnings):
        title = re.sub(r"[\x00-\x1f\x7f-\x9f]+", " ", title).strip()[:120].strip() or name
        label = crs_label(reference)
        file = f"layer-{len(layers)}.json"
        result = convert_layer(title, reference, rows, folder / file, epsg)
        if not result["features"]:
            warnings.append(f"{title} no tiene elementos que se puedan dibujar y no se creó.")
            continue
        if len(layers) == MAX_LAYERS:
            raise ImportProblem(f"El archivo tiene más de {MAX_LAYERS} capas. Divídelo en varios.")
        if label not in systems:
            systems.append(label)
        layers.append({"name": title, "color": color, "file": file, **result})
    if not layers:
        raise ImportProblem("El archivo no tiene elementos que se puedan dibujar.")
    if any(layer["heights"] for layer in layers):
        warnings.append("Las alturas se guardaron con los datos. El mapa dibuja las capas sobre el suelo.")
    return {"crs": ", ".join(systems), "warnings": warnings, "layers": layers}


def main():
    kind, path, name, folder = sys.argv[1], Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    epsg = int(sys.argv[5]) if len(sys.argv) > 5 else None
    resource.setrlimit(resource.RLIMIT_DATA, (2 * 1024 ** 3, 2 * 1024 ** 3))
    for module in (gdal, ogr, osr):
        module.UseExceptions()
    gdal.PushErrorHandler("CPLQuietErrorHandler")
    try:
        result = convert(kind, path, name, folder, epsg)
    except ImportProblem as problem:
        result = {"error": str(problem), "needsEpsg": problem.needs_epsg}
    except MemoryError:
        result = {"error": "El archivo es demasiado grande para convertirlo. Simplifica o divide la capa.", "needsEpsg": False}
    print(json.dumps(result))


if __name__ == "__main__":
    main()

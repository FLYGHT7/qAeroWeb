"""Converts an imported file to GeoJSON layers in WGS 84.

Usage: python3 -I convert.py <kml|shapefile|geojson> <file> <name> <output folder> [EPSG]

Writes layer-N.json to the output folder and describes the result on standard output.
A problem with the file is reported as {"error": ...} and exits with code 0.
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


def message(key, **params):
    """A text for the person importing. The API translates it with spanish.ts."""
    return {"key": key, "params": params}


class ImportProblem(Exception):
    def __init__(self, key, needs_epsg=False, **params):
        super().__init__(key)
        self.message = message(key, **params)
        self.needs_epsg = needs_epsg


def spatial_reference(epsg):
    reference = osr.SpatialReference()
    try:
        reference.ImportFromEPSG(epsg)
    except RuntimeError:
        raise ImportProblem("The code EPSG:{epsg} is not recognized.", needs_epsg=True, epsg=epsg)
    return reference


def crs_label(reference):
    code = reference.GetAuthorityCode(None)
    if not code:
        try:
            reference.AutoIdentifyEPSG()
            code = reference.GetAuthorityCode(None)
        except RuntimeError:
            pass
    return f"EPSG:{code}" if code else reference.GetName() or "?"


# --- Readers. Each one yields (name, CRS, color, [(attributes, OGR geometry or None)]) ---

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
        raise ImportProblem("The GeoJSON is not in UTF-8. Save it with that encoding and upload it again.")
    except json.JSONDecodeError as error:
        raise ImportProblem("The GeoJSON is malformed at line {line}, column {column}.", line=error.lineno, column=error.colno)
    except (ValueError, RecursionError):
        raise ImportProblem("The GeoJSON contains values that are not valid.")

    kind = data.get("type") if isinstance(data, dict) else None
    if kind == "FeatureCollection" and isinstance(data.get("features"), list):
        features = data["features"]
    elif kind == "Feature":
        features = [data]
    elif isinstance(kind, str) and geometry_from(data):
        features = [{"properties": {}, "geometry": data}]
    else:
        raise ImportProblem("The file is not GeoJSON: it has no FeatureCollection, Feature or geometry.")

    declared = data.get("crs")
    if epsg:
        reference = spatial_reference(epsg)
    elif not declared:
        reference = spatial_reference(4326)
    else:
        # Known names only: the field also allows links, which are not followed.
        properties = declared.get("properties") if isinstance(declared, dict) else None
        text = str(properties.get("name")) if isinstance(properties, dict) else ""
        match = re.fullmatch(r"(?:urn:ogc:def:crs:)?EPSG:(?:[\d.]*:)?(\d{4,6})", text, re.IGNORECASE)
        if match:
            reference = spatial_reference(int(match[1]))
        elif re.fullmatch(r"(?:urn:ogc:def:crs:)?OGC:(?:[\d.]*:)?CRS84h?", text, re.IGNORECASE):
            reference = spatial_reference(4326)
        else:
            raise ImportProblem(
                "The GeoJSON declares a coordinate system that is not recognized. Enter its EPSG code.", needs_epsg=True)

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
    text = text_of(element, "coordinates")
    try:
        return positions_in(text)
    except ValueError:
        # Some programs write spaces after the commas.
        return positions_in(re.sub(r"\s*,\s*", ",", text))


def positions_in(text):
    positions = []
    for entry in text.split():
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
    if kind == "Track":
        # Its positions are separated by spaces, and one without data is left empty.
        entries = [(entry.text or "").split() for entry in children(element, "coord")]
        return {"type": "LineString", "coordinates": positions_in(" ".join(",".join(entry) for entry in entries))}
    if kind in ("MultiGeometry", "MultiTrack"):
        return kml_collection([kml_geometry(part) for part in children(element, *KML_GEOMETRIES)])
    raise ValueError(kind)


def kml_collection(parts):
    kinds = {part["type"] for part in parts}
    if len(kinds) == 1 and kinds <= {"Point", "LineString", "Polygon"}:
        return {"type": f"Multi{kinds.pop()}", "coordinates": [part["coordinates"] for part in parts]}
    return {"type": "GeometryCollection", "geometries": parts}


KML_GEOMETRIES = ("Point", "LineString", "LinearRing", "Polygon", "MultiGeometry", "Track", "MultiTrack")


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
        # KML allows one, but some programs write a point and its line together.
        parts = [kml_geometry(element) for element in children(placemark, *KML_GEOMETRIES)]
        if parts:
            geometry = geometry_from(parts[0] if len(parts) == 1 else kml_collection(parts))
    except (ValueError, IndexError, RecursionError):
        pass
    return properties, geometry


def kml_color(style):
    # KML writes colors as alpha, blue, green, red.
    for part in children(style, "PolyStyle", "LineStyle", "IconStyle"):
        match = re.fullmatch(r"#?[0-9a-f]{2}([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})", text_of(part, "color"), re.IGNORECASE)
        if match:
            return f"#{match[3]}{match[2]}{match[1]}".lower()
    return None


def open_kml(path):
    """A KMZ is a ZIP with a KML inside. Google Earth calls it doc.kml; otherwise, the first one closest to the root is used."""
    if not zipfile.is_zipfile(path):
        return path
    try:
        with zipfile.ZipFile(path) as archive:
            entries = [entry for entry in archive.infolist() if entry.filename.lower().endswith(".kml")
                       and "__MACOSX" not in entry.filename and not entry.is_dir()]
            if not entries:
                raise ImportProblem("The KMZ does not contain any .kml file.")
            entry = min(entries, key=lambda entry: (entry.filename.lower() != "doc.kml", entry.filename.count("/")))
            if entry.file_size > MAX_UNPACKED:
                raise ImportProblem("The KMZ contents exceed 100 MB. Split or simplify the layer.")
            return io.BytesIO(archive.read(entry))
    except (RuntimeError, NotImplementedError):
        raise ImportProblem("The KMZ has a password or uses an unsupported compression.")
    except (zipfile.BadZipFile, zlib.error, EOFError, OSError, ValueError) as error:
        print(error, file=sys.stderr)
        raise ImportProblem("The KMZ is damaged. Export it again.")


def read_kml(path, name, epsg, warnings):
    source = open_kml(path)
    try:
        root = ElementTree.parse(source).getroot()
    except ElementTree.ParseError as error:
        line, column = error.position
        raise ImportProblem("The KML is malformed at line {line}, column {column}.", line=line, column=column + 1)
    except (LookupError, ValueError):
        raise ImportProblem("The KML encoding is not recognized. Save it as UTF-8 and upload it again.")
    if local(root) != "kml":
        raise ImportProblem("The file is not KML.")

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
        warnings.append(message("Links and images in the KML are not imported ({kinds}).", kinds=", ".join(sorted(ignored))))

    def color_of(placemark):
        for style in children(placemark, "Style"):
            return kml_color(style)
        reference = text_of(placemark, "styleUrl").lstrip("#")
        style = styles.get(maps.get(reference, reference))
        return kml_color(style) if style is not None else None

    layers = [(text_of(folder, "name") or name, children(folder, "Placemark")) for folder in folders]
    drawable = sum(any(children(placemark, *KML_GEOMETRIES) for placemark in placemarks) for _, placemarks in layers)
    if drawable > MAX_LAYERS:
        # Too many for a layer each: one layer, where every feature says its folder.
        taken = {data.get("name") for data in root.iter() if local(data) in ("Data", "SimpleData")}
        field = "folder"
        while field in taken:
            field += "_"
        warnings.append(message(
            "The file has {count} folders, and at most {maximum} can be separate layers. They are together in one, and the attribute {field} says the folder of each feature.",
            count=drawable, maximum=MAX_LAYERS, field=field))
        color = next(filter(None, (color_of(placemark) for _, placemarks in layers for placemark in placemarks)), None)
        yield name, spatial_reference(4326), color, (
            ({**properties, field: title}, geometry)
            for title, placemarks in layers for properties, geometry in map(kml_row, placemarks))
        return
    for title, placemarks in layers:
        color = next(filter(None, map(color_of, placemarks)), None)
        yield title, spatial_reference(4326), color, map(kml_row, placemarks)


def unpack_shapefiles(path, folder):
    """Extracts only the known parts of each Shapefile, under our own names."""
    try:
        archive = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ImportProblem("The file is not a valid ZIP.")
    with archive:
        entries = [entry for entry in archive.infolist() if not entry.is_dir()]
        for entry in entries:
            parts = PurePosixPath(entry.filename.replace("\\", "/"))
            if parts.is_absolute() or ".." in parts.parts or re.match(r"[A-Za-z]:", entry.filename):
                raise ImportProblem("The ZIP contains paths outside its folder. Compress only the files again.")
        if sum(entry.file_size for entry in entries) > MAX_UNPACKED:
            raise ImportProblem("The ZIP contents exceed 100 MB. Split or simplify the layer.")

        files = {}
        for entry in entries:
            file = PurePosixPath(entry.filename.replace("\\", "/"))
            if "__MACOSX" not in file.parts and not file.name.startswith("."):
                files[str(file.with_suffix("")).lower(), file.suffix.lower()] = entry
        sources = [(stem, PurePosixPath(entry.filename.replace("\\", "/")).stem)
                   for (stem, suffix), entry in files.items() if suffix == ".shp"]
        if not sources:
            raise ImportProblem("The ZIP does not contain any .shp file.")
        for index, (stem, title) in enumerate(sources):
            missing = [suffix for suffix in (".shx", ".dbf") if (stem, suffix) not in files]
            if missing:
                raise ImportProblem("Missing from the ZIP: {files}.", files=", ".join(title + suffix for suffix in missing))
            for suffix in (".shp", ".shx", ".dbf", ".prj", ".cpg"):
                if entry := files.get((stem, suffix)):
                    try:
                        (folder / f"source-{index}{suffix}").write_bytes(archive.read(entry))
                    except (RuntimeError, NotImplementedError):
                        raise ImportProblem("The ZIP has a password or uses an unsupported compression.")
                    except (zipfile.BadZipFile, EOFError, OSError, ValueError) as error:
                        print(error, file=sys.stderr)
                        raise ImportProblem("The ZIP is damaged. Compress the files again.")
            yield title, folder / f"source-{index}.shp", (stem, ".cpg") in files


def read_shapefile(path, name, epsg, warnings):
    for title, source, has_encoding in list(unpack_shapefiles(path, path.parent)):
        try:
            dataset = gdal.OpenEx(str(source), gdal.OF_VECTOR, allowed_drivers=["ESRI Shapefile"])
            layer = dataset.GetLayer(0)
        except RuntimeError as error:
            print(error, file=sys.stderr)
            raise ImportProblem("{title}.shp could not be opened. The file is damaged.", title=title)
        reference = spatial_reference(epsg) if epsg else layer.GetSpatialRef()
        if reference is None:
            raise ImportProblem(
                "{title} has no .prj with its coordinate system. Enter its EPSG code.", needs_epsg=True, title=title)
        if not has_encoding:
            warnings.append(message("{title} has no .cpg file. Check that accented letters read correctly.", title=title))

        def rows():
            try:
                for feature in layer:
                    geometry = feature.GetGeometryRef()
                    yield json.loads(feature.ExportToJson())["properties"], geometry and geometry.Clone()
            except RuntimeError as error:
                print(error, file=sys.stderr)
                raise ImportProblem("{title} has damaged records and could not be read in full.", title=title)
        yield title, reference, None, rows()
        del layer, dataset


# --- Normalization ---

def same_kind(geometry, dimension):
    """Keeps the parts of the original dimension: repairing a polygon can leave stray lines or points."""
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


def repair(geometry):
    """Returns (geometry or None, whether it changed). Each part on its own, so that repairing one does not change the others."""
    if geometry.IsValid():
        return geometry, False
    kind = geometry.GetGeometryName()
    if kind == "LINESTRING":
        # Heights do not count for being valid: a line that only goes up is not, but there is nothing to repair.
        return (geometry, False) if len(set(geometry.GetPoints())) > 1 else (None, True)
    if kind in ("MULTILINESTRING", "GEOMETRYCOLLECTION"):
        whole = ogr.Geometry(geometry.GetGeometryType())
        changed = False
        for index in range(geometry.GetGeometryCount()):
            part, fixed = repair(geometry.GetGeometryRef(index))
            changed = changed or fixed
            if part is not None:
                whole.AddGeometry(part)
        return whole, changed
    try:
        valid = geometry.MakeValid()
    except RuntimeError:
        return None, True
    return valid and same_kind(valid, geometry.GetDimension()), True


def normalize(geometry, transform):
    """Returns (geometry or None, whether it had to be repaired, whether it has vertical lines)."""
    if geometry is None or geometry.IsEmpty():
        return None, False, False
    geometry = geometry.GetLinearGeometry()
    geometry.SetMeasured(False)
    geometry.CloseRings()
    repaired = vertical = False
    if not geometry.IsValid():
        geometry, repaired = repair(geometry)
        if geometry is None or geometry.IsEmpty():
            return None, False, False
        # Once repaired, only vertical lines are still not valid.
        vertical = not geometry.IsValid()
    if transform:
        geometry.Transform(transform)
    return geometry, repaired, vertical


def is_wall(geometry):
    """Whether an area without a surface has different heights: it is vertical."""
    if geometry is None or geometry.GetDimension() != 2:
        return False
    *_, bottom, top = geometry.GetEnvelope3D()
    return bottom < top


def convert_layer(name, reference, rows, output, asked_epsg):
    target = spatial_reference(4326)
    for system in (reference, target):
        system.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    out_of_range = ImportProblem(
        "The coordinates of {name} do not match EPSG:{epsg}. Check the code." if asked_epsg else
        "The coordinates of {name} are not longitude and latitude. Enter their EPSG code.",
        needs_epsg=True, name=name, epsg=asked_epsg)
    try:
        transform = None if reference.IsSame(target) else osr.CoordinateTransformation(reference, target)
    except RuntimeError:
        raise ImportProblem("The coordinate system of {name} cannot be converted. Enter its EPSG code.", needs_epsg=True, name=name)

    count = repaired = skipped = walls = 0
    has_heights = has_vertical = False
    west = south = math.inf
    east = north = -math.inf
    size = 0
    with output.open("w", encoding="utf-8") as file:
        file.write('{"type":"FeatureCollection","features":[')
        for properties, source in rows:
            try:
                geometry, fixed, vertical = normalize(source, transform)
            except RuntimeError:
                raise out_of_range
            if geometry is None:
                skipped += 1
                walls += is_wall(source)
                continue
            left, right, bottom, top = geometry.GetEnvelope()
            if not (-180 <= left <= right <= 180 and -90 <= bottom <= top <= 90):
                raise out_of_range
            west, south, east, north = min(west, left), min(south, bottom), max(east, right), max(north, top)
            has_heights = has_heights or bool(geometry.Is3D())
            has_vertical = has_vertical or vertical
            shape = json.loads(geometry.ExportToJson(options=["COORDINATE_PRECISION=7"]))
            text = json.dumps({"type": "Feature", "properties": properties, "geometry": shape},
                              ensure_ascii=False, separators=(",", ":"))
            size += len(text)
            if size > MAX_UNPACKED:
                raise ImportProblem("{name} is too large for the viewer. Simplify its geometries or split it.", name=name)
            file.write("," + text if count else text)
            count += 1
            repaired += fixed
        file.write("]}")
    return {"features": count, "repaired": repaired, "skipped": skipped, "walls": walls, "heights": has_heights,
            "vertical": has_vertical, "bounds": [west, south, east, north]}


def convert(kind, path, name, folder, epsg):
    warnings = []
    layers = []
    systems = []
    walls = 0
    read = {"geojson": read_geojson, "kml": read_kml, "shapefile": read_shapefile}[kind]
    for title, reference, color, rows in read(path, name, epsg, warnings):
        title = re.sub(r"[\x00-\x1f\x7f-\x9f]+", " ", title).strip()[:120].strip() or name
        label = crs_label(reference)
        file = f"layer-{len(layers)}.json"
        result = convert_layer(title, reference, rows, folder / file, epsg)
        walls += result["walls"]
        if not result["features"]:
            warnings.append(message("{title} has no features that can be drawn and was not created.", title=title))
            continue
        if len(layers) == MAX_LAYERS:
            raise ImportProblem("The file has more than {maximum} layers. Split it into several files.", maximum=MAX_LAYERS)
        if label not in systems:
            systems.append(label)
        layers.append({"name": title, "color": color, "file": file, **result})
    if not layers:
        raise ImportProblem("The file has no features that can be drawn.")
    if any(layer["heights"] for layer in layers):
        warnings.append(message("Heights were kept with the data. The map draws the layers on the ground."))
    if any(layer["vertical"] for layer in layers):
        warnings.append(message("Vertical lines were kept with the data, but they cannot be seen on the map."))
    if walls:
        warnings.append(message("Vertical walls were not imported: {count}. The map draws the layers on the ground, where they have no surface.", count=walls))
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
        result = {"error": problem.message, "needsEpsg": problem.needs_epsg}
    except MemoryError:
        result = {"error": message("The file is too large to convert. Simplify or split the layer."), "needsEpsg": False}
    print(json.dumps(result))


if __name__ == "__main__":
    main()

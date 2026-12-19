"""Extract the local Santa Rosa and performance samples from the documented sources."""

import json
import sys
from pathlib import Path
from urllib.request import urlopen

from osgeo import gdal, ogr

BASE_URL = "https://flyght7.com/hondurasdronemap/data/"
CRS84 = "urn:ogc:def:crs:OGC:1.3:CRS84"


def load_features(filename, directory):
    if directory:
        with (directory / filename).open(encoding="utf-8") as source:
            data = json.load(source)
    else:
        with urlopen(BASE_URL + filename, timeout=30) as source:
            data = json.load(source)
    if data.get("type") != "FeatureCollection":
        raise ValueError(f"{filename} no contiene una colección GeoJSON.")
    if data.get("crs", {}).get("properties", {}).get("name") != CRS84:
        raise ValueError(f"El CRS de {filename} ya no es el CRS84 inventariado.")
    return data["features"]


def santa_rosa(features, name):
    matches = [
        feature for feature in features
        if feature["properties"].get("gid") == 131
        and feature["properties"].get("AirportNam") == "SANTA ROSA"
        and feature["properties"].get("buffer_rad") == "3"
    ]
    if len(matches) != 1:
        raise ValueError(f"Se esperaba un elemento de Santa Rosa en {name}.")
    return matches


def collection(features):
    return {"type": "FeatureCollection", "features": features}


def main():
    directory = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    area = santa_rosa(load_features("areas_airports.geojson", directory), "áreas AIP")
    marker = santa_rosa(load_features("airports.geojson", directory), "puntos AIP")
    protected = load_features("areas_protegidas.geojson", directory)
    valid = []
    gdal.PushErrorHandler("CPLQuietErrorHandler")
    try:
        for feature in protected:
            geometry = ogr.CreateGeometryFromJson(json.dumps(feature["geometry"]))
            if geometry is not None and geometry.IsValid():
                valid.append(feature)
    finally:
        gdal.PopErrorHandler()

    print(
        f"Áreas Protegidas: {len(valid)} de {len(protected)} geometrías válidas; "
        f"{len(protected) - len(valid)} omitidas en la muestra.",
        file=sys.stderr,
    )
    print(json.dumps({
        "area": collection(area),
        "marker": collection(marker),
        "protectedAreas": collection(valid),
    }, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()

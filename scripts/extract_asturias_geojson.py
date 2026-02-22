"""
Extract Asturias municipalities from Spain TopoJSON and convert to GeoJSON.
Asturias INE codes start with '33'.
Also simplifies polygons for low-poly 3D rendering.
"""

import json
from pathlib import Path

# We'll manually decode TopoJSON since the topojson library might not parse this format directly
# TopoJSON → GeoJSON conversion

INPUT = Path("/tmp/spain_topo.json")
OUTPUT = Path(__file__).resolve().parent.parent / "frontend" / "static" / "models" / "asturias_concejos.geojson"


def decode_arc(topology, arc_index):
    """Decode a single arc from quantized topology."""
    transform = topology.get("transform", {})
    scale = transform.get("scale", [1, 1])
    translate = transform.get("translate", [0, 0])

    arc = topology["arcs"][arc_index]
    coords = []
    x, y = 0, 0
    for dx, dy in arc:
        x += dx
        y += dy
        coords.append([
            x * scale[0] + translate[0],
            y * scale[1] + translate[1],
        ])
    return coords


def decode_arcs(topology, arc_indices):
    """Decode a ring of arc indices (handles reversed arcs with ~)."""
    ring = []
    for idx in arc_indices:
        if idx >= 0:
            coords = decode_arc(topology, idx)
        else:
            coords = decode_arc(topology, ~idx)[::-1]
        # Avoid duplicating the junction point
        if ring:
            ring.extend(coords[1:])
        else:
            ring.extend(coords)
    return ring


def topo_to_geojson_feature(topology, geom, properties):
    """Convert a single TopoJSON geometry to a GeoJSON feature."""
    if geom["type"] == "Polygon":
        coordinates = []
        for ring in geom["arcs"]:
            coordinates.append(decode_arcs(topology, ring))
        return {
            "type": "Feature",
            "properties": properties,
            "geometry": {
                "type": "Polygon",
                "coordinates": coordinates,
            },
        }
    elif geom["type"] == "MultiPolygon":
        coordinates = []
        for polygon in geom["arcs"]:
            poly_coords = []
            for ring in polygon:
                poly_coords.append(decode_arcs(topology, ring))
            coordinates.append(poly_coords)
        return {
            "type": "Feature",
            "properties": properties,
            "geometry": {
                "type": "MultiPolygon",
                "coordinates": coordinates,
            },
        }
    return None


def main():
    with open(INPUT) as f:
        topo = json.load(f)

    print(f"Topology objects: {list(topo['objects'].keys())}")

    # Find the municipalities object
    obj_key = list(topo["objects"].keys())[0]
    municipalities = topo["objects"][obj_key]

    print(f"Total geometries: {len(municipalities['geometries'])}")

    # Filter Asturias (INE code starts with '33')
    asturias_features = []
    for geom in municipalities["geometries"]:
        props = geom.get("properties", {})
        mun_id = str(props.get("id", geom.get("id", "")))

        if mun_id.startswith("33"):
            feature = topo_to_geojson_feature(topo, geom, props)
            if feature:
                asturias_features.append(feature)

    print(f"Asturias municipalities found: {len(asturias_features)}")

    # Print names
    for f in sorted(asturias_features, key=lambda x: x["properties"].get("name", x["properties"].get("id", ""))):
        name = f["properties"].get("name", "?")
        pid = f["properties"].get("id", "?")
        num_coords = sum(
            len(ring)
            for poly in (f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]])
            for ring in poly
        )
        print(f"  {pid}: {name} ({num_coords} pts)")

    # Build GeoJSON FeatureCollection
    geojson = {
        "type": "FeatureCollection",
        "features": asturias_features,
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT, "w") as f:
        json.dump(geojson, f)

    size_kb = OUTPUT.stat().st_size / 1024
    print(f"\nSaved: {OUTPUT} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()

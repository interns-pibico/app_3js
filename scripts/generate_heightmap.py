"""
Generate Asturias heightmap from AWS Terrarium terrain tiles.

Terrarium encoding: elevation = (red * 256 + green + blue / 256) - 32768
Output: grayscale PNG where 0=min elevation, 255=max elevation
Also outputs a metadata JSON with min/max elevation and bounds.
"""

import json
import math
import sys
from io import BytesIO
from pathlib import Path

import requests
from PIL import Image

# Asturias bounding box
SOUTH = 42.88
NORTH = 43.67
WEST = -7.18
EAST = -4.51
ZOOM = 10
TILE_SIZE = 256

# Output
OUTPUT_DIR = Path(__file__).resolve().parent.parent / "frontend" / "static" / "models"


def lat_lon_to_tile(lat, lon, zoom):
    """Convert lat/lon to tile x, y at given zoom level."""
    n = 2 ** zoom
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)
    return x, y


def download_tile(z, x, y):
    """Download a single terrarium tile from AWS."""
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
    resp = requests.get(url, timeout=30)
    resp.raise_for_status()
    return Image.open(BytesIO(resp.content))


def terrarium_to_elevation(img):
    """Convert terrarium RGB image to elevation array."""
    import numpy as np
    data = np.array(img, dtype=np.float64)
    elevation = (data[:, :, 0] * 256.0 + data[:, :, 1] + data[:, :, 2] / 256.0) - 32768.0
    return elevation


def main():
    import numpy as np

    # Calculate tile range
    x_min, y_min = lat_lon_to_tile(NORTH, WEST, ZOOM)  # NW corner
    x_max, y_max = lat_lon_to_tile(SOUTH, EAST, ZOOM)  # SE corner

    print(f"Asturias bounds: ({SOUTH},{WEST}) to ({NORTH},{EAST})")
    print(f"Zoom {ZOOM}: tiles x={x_min}-{x_max}, y={y_min}-{y_max}")

    num_x = x_max - x_min + 1
    num_y = y_max - y_min + 1
    total = num_x * num_y
    print(f"Downloading {total} tiles ({num_x}x{num_y})...")

    # Download and stitch tiles
    full_width = num_x * TILE_SIZE
    full_height = num_y * TILE_SIZE
    stitched = Image.new("RGB", (full_width, full_height))

    for ty in range(y_min, y_max + 1):
        for tx in range(x_min, x_max + 1):
            idx = (ty - y_min) * num_x + (tx - x_min) + 1
            sys.stdout.write(f"\r  Tile {idx}/{total} (z={ZOOM}, x={tx}, y={ty})...")
            sys.stdout.flush()
            tile = download_tile(ZOOM, tx, ty)
            px = (tx - x_min) * TILE_SIZE
            py = (ty - y_min) * TILE_SIZE
            stitched.paste(tile, (px, py))

    print("\nProcessing elevation data...")

    # Convert to elevation
    elevation = terrarium_to_elevation(stitched)

    # Clip: sea/negative to 0, cap at 2700m (Asturias max is ~2650m, removes artifacts)
    elevation = np.clip(elevation, 0, 2700)

    min_elev = float(np.min(elevation))
    max_elev = float(np.max(elevation))
    print(f"Elevation range: {min_elev:.1f}m - {max_elev:.1f}m")

    # Normalize to 0-255 grayscale
    if max_elev > min_elev:
        normalized = ((elevation - min_elev) / (max_elev - min_elev) * 255).astype(np.uint8)
    else:
        normalized = np.zeros_like(elevation, dtype=np.uint8)

    heightmap = Image.fromarray(normalized, mode="L")

    # Save outputs
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    heightmap_path = OUTPUT_DIR / "asturias_heightmap.png"
    heightmap.save(heightmap_path, optimize=True)
    print(f"Heightmap saved: {heightmap_path} ({heightmap.size[0]}x{heightmap.size[1]})")

    # Save metadata
    metadata = {
        "bounds": {"south": SOUTH, "north": NORTH, "west": WEST, "east": EAST},
        "elevation": {"min": min_elev, "max": max_elev},
        "zoom": ZOOM,
        "tiles": {"x_range": [x_min, x_max], "y_range": [y_min, y_max]},
        "image_size": [heightmap.size[0], heightmap.size[1]],
    }
    meta_path = OUTPUT_DIR / "asturias_metadata.json"
    with open(meta_path, "w") as f:
        json.dump(metadata, f, indent=2)
    print(f"Metadata saved: {meta_path}")


if __name__ == "__main__":
    main()

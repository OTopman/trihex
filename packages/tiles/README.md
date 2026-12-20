# @trihex/tiles

Dynamic Mapbox Vector Tile (MVT) server and static GeoJSONL/PMTiles exporter for [TriHex](../../README.md).

## CLI
```bash
# Serve dynamic global MVT tiles for MapLibre GL
trihex-tiles serve --port 8080 --mode hexDual --max-zoom 12

# Export GeoJSONL and print the tippecanoe command for .pmtiles
trihex-tiles export --out grid.geojsonl --min-zoom 0 --max-zoom 4 --mode hexDual
```

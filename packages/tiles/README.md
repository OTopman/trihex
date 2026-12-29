# @trihex/tiles

Dynamic Mapbox Vector Tile (MVT) server and static GeoJSONL/PMTiles exporter for [TriHex](https://github.com/OTopman/trihex#readme) grids.

## Install

```bash
npm install trihex @trihex/tiles
```

## CLI

```bash
# Serve dynamic global MVT tiles + TileJSON 3.0.0 for MapLibre GL
npx trihex-tiles serve --port 8080 --mode hexDual --max-zoom 12

# Export GeoJSONL and print the tippecanoe command for .pmtiles
npx trihex-tiles export --out grid.geojsonl --min-zoom 0 --max-zoom 4 --mode hexDual
```

## Programmatic API

```ts
import { createTileServer, buildVectorTile, resolutionForZoom } from '@trihex/tiles';

const server = createTileServer({ mode: 'hexDual', maxZoom: 12 });
server.listen(8080);
```

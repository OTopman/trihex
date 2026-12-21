import http from 'node:http';
import { buildVectorTile, TileBuildOptions } from './tile-builder';

export interface TileServerOptions extends TileBuildOptions {
  port?: number;
  host?: string;
  minZoom?: number;
  maxZoom?: number;
  cors?: boolean;
}

const TILE_PATH_RE = /^\/(\d+)\/(\d+)\/(\d+)\.mvt$/;

/**
 * Creates a lightweight zero-framework HTTP server serving dynamic TriHex MVT tiles:
 *  - `GET /{z}/{x}/{y}.mvt`
 *  - `GET /tilejson.json` (TileJSON 3.0.0 metadata for MapLibre GL)
 *  - `GET /health`
 */
export function createTileServer(options: TileServerOptions = {}): http.Server {
  const minZoom = options.minZoom ?? 0;
  const maxZoom = options.maxZoom ?? 12;
  const cors = options.cors ?? true;
  const layerName = options.layerName ?? 'trihex';

  return http.createServer((req, res) => {
    if (cors) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (url.pathname === '/tilejson.json') {
      const origin = `http://${req.headers.host ?? 'localhost'}`;
      const tileJson = {
        tilejson: '3.0.0',
        name: `TriHex Grid (${options.mode ?? 'hexDual'})`,
        tiles: [`${origin}/{z}/{x}/{y}.mvt`],
        minzoom: minZoom,
        maxzoom: maxZoom,
        bounds: [-180, -85.05112878, 180, 85.05112878],
        vector_layers: [{ id: layerName, fields: { id: 'String', res: 'Number', face: 'Number', isPentagon: 'Boolean', areaKm2: 'Number' } }],
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(tileJson, null, 2));
      return;
    }

    const match = TILE_PATH_RE.exec(url.pathname);
    if (!match) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const z = Number(match[1]);
    const x = Number(match[2]);
    const y = Number(match[3]);
    if (z < minZoom || z > maxZoom) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Zoom ${z} out of bounds [${minZoom}, ${maxZoom}]` }));
      return;
    }

    try {
      const pbf = buildVectorTile(z, x, y, options);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.mapbox-vector-tile',
        'Cache-Control': 'public, max-age=3600',
        'Content-Length': pbf.byteLength,
      });
      res.end(pbf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err instanceof RangeError ? 400 : 500;
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: msg }));
    }
  });
}

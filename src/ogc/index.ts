/**
 * `trihex/ogc` — Zero-dependency Node.js OGC API - DGGS reference server.
 *
 * Implements the core endpoints of OGC API - DGGS (OGC 21-038):
 *   - GET /dggs
 *   - GET /dggs/trihex
 *   - GET /dggs/trihex/zones?bbox=minLng,minLat,maxLng,maxLat&zone-level=r&mode=triangle|hexDual&f=json|geojson
 *   - GET /dggs/trihex/zones/{zoneId}
 *   - GET /dggs/trihex/zones/{zoneId}/data
 *
 * Uses `node:http` only (zero third-party runtime dependencies).
 */
import http from 'node:http';
import { getCellNeighbors } from '../adjacency';
import { bboxToCells } from '../bounds';
import { cellToGeoJSON, hexDualToGeoJSON } from '../geojson';
import {
  getCellFace,
  getCellResolution,
  getHexNeighbors,
  isDualCellId,
  isPentagon,
  primalToDualCells,
} from '../hex-dual';
import { cellArea, cellPerimeter } from '../spatial-metrics';
import { cellToChildren, cellToParent } from '../triangle-quadtree';
import { BBox, TriHexId } from '../types';
import { cellToZoneId, cellToZoneURI, zoneIdToCell } from '../zone-id';

export interface OgcServerOptions {
  /** Optional provider returning payload data for `GET /dggs/trihex/zones/{zoneId}/data`. */
  dataProvider?: (zoneId: string, cellId: TriHexId) => unknown | Promise<unknown>;
  /** Emit permissive CORS headers (default: `true`). */
  cors?: boolean;
  /** Maximum number of zones returned from `/zones` queries (default: `2000`). */
  maxZones?: number;
  /** Optional public base URL used in hypermedia links. */
  baseUrl?: string;
}

const DGGRS_DEFINITION = {
  id: 'trihex',
  title: 'TriHex Discrete Global Grid Reference System',
  description:
    '63-bit signed-safe icosahedral 1:4 triangular quadtree with genuine spherical Voronoi hexagonal dual (12 pentagonal Euler singularities).',
  uri: 'urn:ogc:dggrs:trihex',
  uriStatus: 'proposed (not officially registered with OGC)',
  conformsTo: [
    'http://www.opengis.net/doc/AS/dggs/2.0',
    'http://www.opengis.net/spec/ogcapi-dggs-1/1.0/conf/core',
  ],
  refinementRatio: 4,
  minRefinementLevel: 0,
  maxRefinementLevel: 15,
  basePolyhedron: 'regular-icosahedron',
  projection: 'radial-gnomonic-unit-sphere',
};

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  contentType = 'application/json'
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(payload, 'utf8'),
  });
  res.end(payload);
}

function parseBBox(raw: string | null): BBox {
  if (!raw) {
    return [-180, -85, 180, 85];
  }
  const parts = raw.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new RangeError(`Invalid bbox "${raw}" (expected minLng,minLat,maxLng,maxLat)`);
  }
  return parts as BBox;
}

function zoneFeature(id: TriHexId): Record<string, unknown> {
  const dual = isDualCellId(id);
  const f = dual ? hexDualToGeoJSON(id) : cellToGeoJSON(id);
  const zoneId = cellToZoneId(id);
  return {
    type: 'Feature',
    id: zoneId,
    geometry: f.geometry,
    properties: {
      zoneId,
      uri: cellToZoneURI(id),
      hexId: id.toString(16).padStart(16, '0'),
      face: getCellFace(id),
      zoneLevel: getCellResolution(id),
      mode: dual ? 'hexDual' : 'triangle',
      isPentagon: dual ? isPentagon(id) : false,
      areaM2: cellArea(id, 'm2'),
      perimeterM: cellPerimeter(id, 'm'),
    },
  };
}

/**
 * Creates a lightweight Node.js `http.Server` exposing OGC API - DGGS endpoints for TriHex.
 */
export function createOgcServer(options: OgcServerOptions = {}): http.Server {
  const cors = options.cors ?? true;
  const maxZones = options.maxZones ?? 2_000;

  return http.createServer(async (req, res) => {
    if (cors) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const origin = options.baseUrl ?? `http://${req.headers.host ?? 'localhost'}`;
    const url = new URL(req.url ?? '/', origin);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (pathname === '/dggs') {
        sendJson(res, 200, {
          dggrs: [
            {
              id: 'trihex',
              title: DGGRS_DEFINITION.title,
              links: [
                { rel: 'self', href: `${origin}/dggs/trihex`, type: 'application/json' },
                { rel: 'zones', href: `${origin}/dggs/trihex/zones`, type: 'application/json' },
              ],
            },
          ],
        });
        return;
      }

      if (pathname === '/dggs/trihex') {
        sendJson(res, 200, {
          ...DGGRS_DEFINITION,
          links: [
            { rel: 'self', href: `${origin}/dggs/trihex`, type: 'application/json' },
            { rel: 'zones', href: `${origin}/dggs/trihex/zones`, type: 'application/json' },
          ],
        });
        return;
      }

      if (pathname === '/dggs/trihex/zones') {
        const bbox = parseBBox(url.searchParams.get('bbox'));
        const levelRaw = url.searchParams.get('zone-level') ?? '2';
        const level = Number(levelRaw);
        if (!Number.isInteger(level) || level < 0 || level > 15) {
          sendJson(res, 400, {
            error: `Invalid zone-level "${levelRaw}" (expected integer 0..15)`,
          });
          return;
        }
        const mode = url.searchParams.get('mode') === 'hexDual' ? 'hexDual' : 'triangle';
        const format = url.searchParams.get('f') === 'geojson' ? 'geojson' : 'json';

        const primal = bboxToCells(bbox, level, { maxCells: maxZones });
        let cells: TriHexId[];
        if (mode === 'hexDual') {
          const seen = new Set<TriHexId>();
          cells = [];
          for (const p of primal) {
            for (const d of primalToDualCells(p)) {
              if (!seen.has(d)) {
                seen.add(d);
                cells.push(d);
              }
            }
          }
        } else {
          cells = primal;
        }

        if (cells.length > maxZones) {
          sendJson(res, 400, {
            error: `Query matched ${cells.length} zones, exceeding maxZones (${maxZones}). Use a smaller bbox or coarser zone-level.`,
          });
          return;
        }

        if (format === 'geojson') {
          sendJson(
            res,
            200,
            { type: 'FeatureCollection', features: cells.map(zoneFeature) },
            'application/geo+json'
          );
        } else {
          sendJson(res, 200, {
            dggrs: 'trihex',
            zoneLevel: level,
            mode,
            count: cells.length,
            zones: cells.map(cellToZoneId),
          });
        }
        return;
      }

      const dataMatch = /^\/dggs\/trihex\/zones\/([^/]+)\/data$/.exec(pathname);
      if (dataMatch) {
        const zoneId = decodeURIComponent(dataMatch[1]);
        const cellId = zoneIdToCell(zoneId);
        if (!options.dataProvider) {
          sendJson(res, 404, { error: 'No dataProvider configured on this OGC server' });
          return;
        }
        const data = await options.dataProvider(zoneId, cellId);
        sendJson(res, 200, { zoneId, cellId: cellId.toString(16).padStart(16, '0'), data });
        return;
      }

      const zoneMatch = /^\/dggs\/trihex\/zones\/([^/]+)$/.exec(pathname);
      if (zoneMatch) {
        const zoneId = decodeURIComponent(zoneMatch[1]);
        const cellId = zoneIdToCell(zoneId);
        const dual = isDualCellId(cellId);
        const level = getCellResolution(cellId);
        const neighbors = (dual ? getHexNeighbors(cellId) : getCellNeighbors(cellId)).map(
          cellToZoneId
        );
        const parent = !dual && level > 0 ? cellToZoneId(cellToParent(cellId)) : null;
        const children = !dual && level < 15 ? cellToChildren(cellId).map(cellToZoneId) : [];

        sendJson(res, 200, {
          ...zoneFeature(cellId),
          topology: { parent, children, neighbors },
          links: [
            {
              rel: 'self',
              href: `${origin}/dggs/trihex/zones/${zoneId}`,
              type: 'application/json',
            },
            {
              rel: 'data',
              href: `${origin}/dggs/trihex/zones/${zoneId}/data`,
              type: 'application/json',
            },
          ],
        });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isBadInput =
        err instanceof RangeError ||
        err instanceof TypeError ||
        /Invalid TriHex (zoneId|zone URI)/i.test(msg);
      sendJson(res, isBadInput ? 400 : 500, { error: msg });
    }
  });
}

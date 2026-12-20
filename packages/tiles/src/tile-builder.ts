import type { Feature, FeatureCollection, Polygon } from 'geojson';
import geojsonvt from 'geojson-vt';
import {
  BBox,
  bboxToCells,
  cellArea,
  cellToGeoJSON,
  cellToString,
  getCellFace,
  getCellResolution,
  hexDualToGeoJSON,
  isPentagon,
  primalToDualCells,
  TriHexId,
} from 'trihex';
import vtPbf from 'vt-pbf';
import { resolutionForZoom } from './zoom';

export interface TileBuildOptions {
  mode?: 'triangle' | 'hexDual';
  resolution?: number;
  resolutionOffset?: number;
  maxCells?: number;
  layerName?: string;
  getProperties?: (id: TriHexId) => Record<string, unknown>;
}

const MAX_MERCATOR_LAT = 85.05112878;

function tileYToLat(y: number, n: number): number {
  const rad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, (rad * 180) / Math.PI));
}

/**
 * Converts slippy-map tile coordinates `(z, x, y)` into a Web Mercator geographic
 * bounding box `[minLng, minLat, maxLng, maxLat]`.
 */
export function tileToBBox(z: number, x: number, y: number): BBox {
  if (!Number.isInteger(z) || z < 0 || z > 22) {
    throw new RangeError(`Invalid zoom level ${z} (expected integer 0..22)`);
  }
  const n = 1 << z;
  if (!Number.isInteger(x) || x < 0 || x >= n || !Number.isInteger(y) || y < 0 || y >= n) {
    throw new RangeError(`Invalid tile coordinates (${z}/${x}/${y})`);
  }
  const minLng = (x / n) * 360 - 180;
  const maxLng = ((x + 1) / n) * 360 - 180;
  const maxLat = tileYToLat(y, n);
  const minLat = tileYToLat(y + 1, n);
  return [minLng, minLat, maxLng, maxLat];
}

function unwrapFeatureRing(ring: [number, number][]): [number, number][] {
  if (ring.length === 0) return ring;
  const refLng = ring[0][0];
  return ring.map(([lng, lat]) => {
    let adjusted = lng;
    while (adjusted - refLng > 180) adjusted -= 360;
    while (adjusted - refLng < -180) adjusted += 360;
    return [adjusted, lat];
  });
}

function collectTileCells(bbox: BBox, res: number, mode: 'triangle' | 'hexDual', maxCells: number): TriHexId[] {
  const primal = bboxToCells(bbox, res, { maxCells });
  if (mode === 'triangle') {
    return primal;
  }
  const seen = new Set<TriHexId>();
  const duals: TriHexId[] = [];
  for (const p of primal) {
    for (const d of primalToDualCells(p)) {
      if (!seen.has(d)) {
        seen.add(d);
        duals.push(d);
      }
    }
  }
  return duals;
}

/**
 * Builds an RFC 7946 GeoJSON FeatureCollection covering slippy tile `(z, x, y)`.
 */
export function buildTileGeoJSON(
  z: number,
  x: number,
  y: number,
  options: TileBuildOptions = {}
): FeatureCollection<Polygon> {
  const mode = options.mode ?? 'hexDual';
  const res = options.resolution ?? resolutionForZoom(z, { offset: options.resolutionOffset });
  const maxCells = options.maxCells ?? 50_000;
  const bbox = tileToBBox(z, x, y);
  const cells = collectTileCells(bbox, res, mode, maxCells);

  const features: Feature<Polygon>[] = cells.map((id) => {
    const f = mode === 'hexDual' ? hexDualToGeoJSON(id) : cellToGeoJSON(id);
    const props: Record<string, unknown> = {
      id: cellToString(id),
      res: getCellResolution(id),
      face: getCellFace(id),
      isPentagon: mode === 'hexDual' ? isPentagon(id) : false,
      areaKm2: Number(cellArea(id, 'km2').toFixed(6)),
    };
    if (options.getProperties) {
      Object.assign(props, options.getProperties(id));
    }
    return {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: f.geometry.coordinates.map(unwrapFeatureRing),
      },
      properties: props,
    };
  });

  return { type: 'FeatureCollection', features };
}

/**
 * Generates a Mapbox Vector Tile (Protobuf `.mvt`) buffer for slippy tile `(z, x, y)`.
 */
export function buildVectorTile(
  z: number,
  x: number,
  y: number,
  options: TileBuildOptions = {}
): Uint8Array {
  const layerName = options.layerName ?? 'trihex';
  const fc = buildTileGeoJSON(z, x, y, options);
  const index = geojsonvt(fc, {
    maxZoom: z,
    indexMaxZoom: z,
    indexMaxPoints: 0,
    extent: 4096,
    buffer: 64,
    tolerance: 0,
  });
  const tile = index.getTile(z, x, y);
  if (!tile) {
    return new Uint8Array(0);
  }
  return vtPbf.fromGeojsonVt({ [layerName]: tile }, { version: 2 });
}

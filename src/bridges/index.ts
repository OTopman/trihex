/**
 * `trihex/bridges` — Optional-peer conversion bridges between TriHex, Uber H3, and Google S2.
 *
 * NOTE: Inter-DGGS conversions are **approximations, not bijections**.
 *  - `method: 'center'` maps a cell center to the single enclosing target cell (fast, lossy).
 *  - `method: 'cover'` fills the source cell's boundary polygon in the target grid (coverage set).
 *
 * Requires optional peer dependencies:
 *  - `h3-js` (^4.0.0) for H3 conversions
 *  - `s2js` (>=1.0.0) for S2 conversions
 */
import { getHexDual, getHexDualBoundary, isDualCellId, latLngToDualCell } from '../hex-dual';
import { geoToVector3D, projectToFace } from '../icosahedron';
import { polygonToCells } from '../rasterization';
import { getResolutionAvgArea } from '../spatial-metrics';
import {
  barycentricToMorton,
  cellToBoundary,
  cellToLatLng,
  packTriHexId,
} from '../triangle-quadtree';
import { GeoCoord, TriHexId } from '../types';
import { validateCellId, validateResolution } from '../validation';

const RAD2DEG = 180 / Math.PI;

function encodePrimal(lat: number, lng: number, resolution: number): TriHexId {
  const vec = geoToVector3D(lat, lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}

const EARTH_AREA_KM2 = 510_072_000;

/** Approximate global average cell area (km²) for H3 resolutions 0..15. */
const H3_AVG_AREA_KM2 = [
  4_357_449.416, 609_788.4418, 86_801.7804, 12_393.4347, 1_770.3477, 252.9039, 36.1291, 5.1613,
  0.7373, 0.1053, 0.015, 0.00215, 0.000307, 0.0000439, 0.00000627, 0.000000895,
];

export interface BridgeConvertOptions {
  /** `'center'` (default, single cell) or `'cover'` (boundary polygon coverage). */
  method?: 'center' | 'cover';
  /** Output TriHex lattice mode for `*ToTriHex` functions (`'triangle'` default | `'hexDual'`). */
  mode?: 'triangle' | 'hexDual';
}

interface H3Module {
  cellToLatLng(h3Index: string): [number, number];
  cellToBoundary(h3Index: string, formatAsGeoJson?: boolean): [number, number][];
  latLngToCell(lat: number, lng: number, res: number): string;
  polygonToCells(coordinates: [number, number][], res: number, isGeoJson?: boolean): string[];
}

interface S2CellLike {
  centerPoint(): unknown;
  vertex(k: number): unknown;
}

interface S2Module {
  s2: {
    cellid: {
      fromToken(token: string): bigint;
      toToken(id: bigint): string;
      fromLatLng(latLng: unknown): bigint;
      parent(id: bigint, level: number): bigint;
      latLng(id: bigint): { lat: number; lng: number };
    };
    LatLng: {
      fromDegrees(lat: number, lng: number): unknown;
      fromPoint(p: unknown): { lat: number; lng: number };
    };
    Cell: { fromCellID(id: bigint): S2CellLike };
  };
}

async function loadH3(): Promise<H3Module> {
  try {
    return (await import('h3-js')) as unknown as H3Module;
  } catch (err) {
    throw new Error(
      'Install optional peer dependency "h3-js" (^4.0.0) to use H3 conversions in "trihex/bridges".',
      { cause: err }
    );
  }
}

async function loadS2(): Promise<S2Module> {
  try {
    return (await import('s2js')) as unknown as S2Module;
  } catch (err) {
    throw new Error(
      'Install optional peer dependency "s2js" (>=1.0.0) to use S2 conversions in "trihex/bridges".',
      { cause: err }
    );
  }
}

/**
 * Selects the TriHex resolution whose average cell area matches an H3 (0..15) or S2 (0..30)
 * level most closely in log-area ratio. Pure math — does not require optional peers.
 */
export function resolutionMatch(
  sourceSystem: 'h3' | 's2',
  sourceRes: number,
  mode: 'triangle' | 'hexDual' = 'triangle'
): number {
  let targetAreaKm2: number;
  if (sourceSystem === 'h3') {
    if (!Number.isInteger(sourceRes) || sourceRes < 0 || sourceRes > 15) {
      throw new RangeError(`H3 resolution must be an integer in [0, 15]. Received ${sourceRes}`);
    }
    targetAreaKm2 = H3_AVG_AREA_KM2[sourceRes];
  } else if (sourceSystem === 's2') {
    if (!Number.isInteger(sourceRes) || sourceRes < 0 || sourceRes > 30) {
      throw new RangeError(`S2 level must be an integer in [0, 30]. Received ${sourceRes}`);
    }
    targetAreaKm2 = EARTH_AREA_KM2 / (6 * Math.pow(4, sourceRes));
  } else {
    throw new TypeError(
      `Unsupported sourceSystem "${String(sourceSystem)}" (expected 'h3' or 's2')`
    );
  }

  let bestRes = 0;
  let bestDiff = Infinity;
  for (let r = 0; r <= 15; r++) {
    const area = getResolutionAvgArea(r, mode, 'km2');
    const diff = Math.abs(Math.log(area / targetAreaKm2));
    if (diff < bestDiff) {
      bestDiff = diff;
      bestRes = r;
    }
  }
  return bestRes;
}

function getTriHexBoundaryAndCenter(id: TriHexId): { center: GeoCoord; boundary: GeoCoord[] } {
  if (isDualCellId(id)) {
    const dual = getHexDual(id);
    return { center: dual.center, boundary: getHexDualBoundary(id) };
  }
  return { center: cellToLatLng(id), boundary: cellToBoundary(id) };
}

/**
 * Converts an Uber H3 index into one or more TriHex cells at `resolution`.
 * Approximate (not a bijection). Requires optional peer `h3-js`.
 */
export async function h3ToTriHex(
  h3Index: string,
  resolution: number,
  options: BridgeConvertOptions = {}
): Promise<TriHexId[]> {
  validateResolution(resolution);
  const method = options.method ?? 'center';
  const mode = options.mode ?? 'triangle';
  const h3 = await loadH3();

  if (method === 'center') {
    const [lat, lng] = h3.cellToLatLng(h3Index);
    const id =
      mode === 'hexDual'
        ? latLngToDualCell(lat, lng, resolution)
        : encodePrimal(lat, lng, resolution);
    return [id];
  }

  const ring: GeoCoord[] = h3.cellToBoundary(h3Index, false).map(([lat, lng]) => ({ lat, lng }));
  const primal = polygonToCells(ring, resolution, { mode: 'intersects' });
  if (primal.length === 0) {
    const [lat, lng] = h3.cellToLatLng(h3Index);
    primal.push(encodePrimal(lat, lng, resolution));
  }
  if (mode === 'triangle') return primal;

  const seen = new Set<TriHexId>();
  const out: TriHexId[] = [];
  for (const p of primal) {
    const c = cellToLatLng(p);
    const d = latLngToDualCell(c.lat, c.lng, resolution);
    if (!seen.has(d)) {
      seen.add(d);
      out.push(d);
    }
  }
  return out;
}

/**
 * Converts a TriHex cell into one or more Uber H3 indexes at `h3Resolution`.
 * Approximate (not a bijection). Requires optional peer `h3-js`.
 */
export async function triHexToH3(
  cellId: TriHexId,
  h3Resolution: number,
  options: { method?: 'center' | 'cover' } = {}
): Promise<string[]> {
  validateCellId(cellId);
  if (!Number.isInteger(h3Resolution) || h3Resolution < 0 || h3Resolution > 15) {
    throw new RangeError(`H3 resolution must be an integer in [0, 15]. Received ${h3Resolution}`);
  }
  const method = options.method ?? 'center';
  const h3 = await loadH3();
  const { center, boundary } = getTriHexBoundaryAndCenter(cellId);

  if (method === 'center') {
    return [h3.latLngToCell(center.lat, center.lng, h3Resolution)];
  }

  const ring: [number, number][] = boundary.map((c) => [c.lat, c.lng]);
  ring.push([ring[0][0], ring[0][1]]);
  const covered = h3.polygonToCells(ring, h3Resolution, false);
  return covered.length > 0 ? covered : [h3.latLngToCell(center.lat, center.lng, h3Resolution)];
}

/**
 * Converts a Google S2 cell token into one or more TriHex cells at `resolution`.
 * Approximate (not a bijection). Requires optional peer `s2js`.
 */
export async function s2ToTriHex(
  s2Token: string,
  resolution: number,
  options: BridgeConvertOptions = {}
): Promise<TriHexId[]> {
  validateResolution(resolution);
  const method = options.method ?? 'center';
  const mode = options.mode ?? 'triangle';
  const { s2 } = await loadS2();
  const { cellid } = s2;

  const s2Id = cellid.fromToken(s2Token);
  const ll = cellid.latLng(s2Id);
  const centerLat = ll.lat * RAD2DEG;
  const centerLng = ll.lng * RAD2DEG;

  if (method === 'center') {
    const id =
      mode === 'hexDual'
        ? latLngToDualCell(centerLat, centerLng, resolution)
        : encodePrimal(centerLat, centerLng, resolution);
    return [id];
  }

  const s2Cell = s2.Cell.fromCellID(s2Id);
  const ring: GeoCoord[] = [0, 1, 2, 3].map((k) => {
    const vll = s2.LatLng.fromPoint(s2Cell.vertex(k));
    return { lat: vll.lat * RAD2DEG, lng: vll.lng * RAD2DEG };
  });
  const primal = polygonToCells(ring, resolution, { mode: 'intersects' });
  if (primal.length === 0) {
    primal.push(encodePrimal(centerLat, centerLng, resolution));
  }
  if (mode === 'triangle') return primal;

  const seen = new Set<TriHexId>();
  const out: TriHexId[] = [];
  for (const p of primal) {
    const c = cellToLatLng(p);
    const d = latLngToDualCell(c.lat, c.lng, resolution);
    if (!seen.has(d)) {
      seen.add(d);
      out.push(d);
    }
  }
  return out;
}

/**
 * Converts a TriHex cell into one or more Google S2 cell tokens at `s2Level`.
 * Approximate (not a bijection). Requires optional peer `s2js`.
 */
export async function triHexToS2(
  cellId: TriHexId,
  s2Level: number,
  options: { method?: 'center' | 'cover' } = {}
): Promise<string[]> {
  validateCellId(cellId);
  if (!Number.isInteger(s2Level) || s2Level < 0 || s2Level > 30) {
    throw new RangeError(`S2 level must be an integer in [0, 30]. Received ${s2Level}`);
  }
  const method = options.method ?? 'center';
  const { s2 } = await loadS2();
  const { cellid } = s2;
  const { center, boundary } = getTriHexBoundaryAndCenter(cellId);

  const encode = (lat: number, lng: number): string => {
    const leaf = cellid.fromLatLng(s2.LatLng.fromDegrees(lat, lng));
    return cellid.toToken(cellid.parent(leaf, s2Level));
  };

  if (method === 'center') {
    return [encode(center.lat, center.lng)];
  }

  const tokens = new Set<string>([encode(center.lat, center.lng)]);
  for (const v of boundary) {
    tokens.add(encode(v.lat, v.lng));
  }
  return Array.from(tokens);
}

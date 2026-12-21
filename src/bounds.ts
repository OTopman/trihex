import { getHexDual, getHexDualBoundary, isDualCellId, isPrimalCellId } from './hex-dual';
import {
  crossProduct,
  dotProduct,
  geoToVector3D,
  inverseProjectFromFaceInto,
  normalize,
  PROJ_SCRATCH,
  projectGeoToFaceScratch,
  vector3DToGeo,
} from './icosahedron';
import { polygonToCells, RasterizePolygonOptions } from './rasterization';
import { cellArea } from './spatial-metrics';
import { isVectorInSphericalRing } from './spherical';
import { barycentricToMortonInt, cellToBoundary, cellToLatLng } from './triangle-quadtree';
import { BBox, CellsToCentroidOptions, GeoCoord, TriHexId, Vector3D } from './types';
import {
  PRIMAL_PREFIX,
  validateCellId,
  validateCoordinates,
  validateHomogeneousType,
  validateResolution,
} from './validation';

const LOW32_MASK = 0xffffffffn;

const RAD2DEG = 180 / Math.PI;
const NORTH_POLE: Vector3D = [0, 0, 1];
const SOUTH_POLE: Vector3D = [0, 0, -1];
const PARALLEL_STEP_DEG = 0.5;
const POLE_EPS_DEG = 1e-9;
const EPS = 1e-12;

type LngInterval = [number, number];

function clampUnit(x: number): number {
  return Math.max(-1, Math.min(1, x));
}

function latFromZ(z: number): number {
  return Math.asin(clampUnit(z)) * RAD2DEG;
}

/**
 * Returns true if unit vector `p` lies on the minor great-circle arc from `a` to `b`,
 * where `n` is the unit normal `normalize(a × b)`.
 */
function isOnMinorArc(p: Vector3D, a: Vector3D, b: Vector3D, n: Vector3D): boolean {
  return dotProduct(crossProduct(a, p), n) >= -EPS && dotProduct(crossProduct(p, b), n) >= -EPS;
}

/**
 * Computes the latitude range [minLat, maxLat] attained along the minor great-circle arc A→B.
 * Because cell edges follow great circles (not parallels), high-latitude edges bulge poleward
 * between their endpoints.
 */
function arcLatExtrema(a: Vector3D, b: Vector3D): [number, number] {
  const latA = latFromZ(a[2]);
  const latB = latFromZ(b[2]);
  let minLat = Math.min(latA, latB);
  let maxLat = Math.max(latA, latB);

  const nRaw = crossProduct(a, b);
  const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]);
  if (nLen < EPS) {
    return [minLat, maxLat];
  }
  const n: Vector3D = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];

  // Projection of ẑ onto the plane perpendicular to n points to the great circle's max-z point.
  const px = -n[0] * n[2];
  const py = -n[1] * n[2];
  const pz = 1 - n[2] * n[2];
  const pLen = Math.hypot(px, py, pz);
  if (pLen < EPS) {
    // Great circle lies on the equator (n = ±ẑ).
    return [minLat, maxLat];
  }

  const pMax: Vector3D = [px / pLen, py / pLen, pz / pLen];
  const pMin: Vector3D = [-pMax[0], -pMax[1], -pMax[2]];

  if (isOnMinorArc(pMax, a, b, n)) {
    maxLat = Math.max(maxLat, latFromZ(pMax[2]));
  }
  if (isOnMinorArc(pMin, a, b, n)) {
    minLat = Math.min(minLat, latFromZ(pMin[2]));
  }

  return [minLat, maxLat];
}

/**
 * Adds the longitude interval(s) covered by the shorter arc between `lngA` and `lngB`
 * (splitting at ±180° when the edge crosses the antimeridian).
 */
function pushEdgeLngIntervals(out: LngInterval[], lngA: number, lngB: number): void {
  let delta = lngB - lngA;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;

  if (delta >= 0) {
    const end = lngA + delta;
    if (end <= 180) {
      out.push([lngA, end]);
    } else {
      out.push([lngA, 180], [-180, end - 360]);
    }
  } else {
    const start = lngA + delta;
    if (start >= -180) {
      out.push([start, lngA]);
    } else {
      out.push([start + 360, 180], [-180, lngA]);
    }
  }
}

/**
 * Computes the shortest circular longitude interval [minLng, maxLng] covering all given
 * non-wrapping sub-intervals in [-180, 180]. Returns `minLng > maxLng` (RFC 7946 §5.2)
 * when the shortest enclosing interval crosses the antimeridian.
 */
function mergeLongitudeIntervals(intervals: LngInterval[]): LngInterval {
  if (intervals.length === 0) return [-180, 180];

  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: LngInterval[] = [[sorted[0][0], sorted[0][1]]];

  for (let i = 1; i < sorted.length; i++) {
    const curr = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] <= curr[1] + EPS) {
      if (next[1] > curr[1]) curr[1] = next[1];
    } else {
      merged.push([next[0], next[1]]);
    }
  }

  if (merged.length === 1) {
    return merged[0];
  }

  // Find the largest gap between consecutive merged intervals (including the wrap-around gap).
  let maxGap = -1;
  let gapStart = 0;
  let gapEnd = 0;

  for (let i = 0; i < merged.length; i++) {
    const a = merged[i];
    const b = merged[(i + 1) % merged.length];
    const gap = i === merged.length - 1 ? b[0] + 360 - a[1] : b[0] - a[1];
    if (gap > maxGap) {
      maxGap = gap;
      gapStart = a[1];
      gapEnd = b[0];
    }
  }

  if (maxGap <= EPS) {
    return [-180, 180];
  }

  // The complement of the largest gap runs eastward from gapEnd to gapStart.
  return [gapEnd, gapStart];
}

function boundaryForCell(id: TriHexId, mode?: 'triangle' | 'hexDual'): GeoCoord[] {
  const effectiveMode = mode ?? (isDualCellId(id) ? 'hexDual' : 'triangle');
  if (effectiveMode === 'hexDual') {
    return getHexDualBoundary(id);
  }
  if (!isPrimalCellId(id)) {
    throw new TypeError(
      `Expected primal triangle cell ID in 'triangle' mode, received dual ID 0x${id.toString(16)}`
    );
  }
  return cellToBoundary(id);
}

function boundaryBBox(boundary: GeoCoord[]): { bbox: BBox; touchesPole: boolean } {
  const n = boundary.length;
  const vectors: Vector3D[] = boundary.map((c) => geoToVector3D(c.lat, c.lng));
  const closedRing = [...boundary, boundary[0]];

  let minLat = Infinity;
  let maxLat = -Infinity;
  const lngIntervals: LngInterval[] = [];

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [eMinLat, eMaxLat] = arcLatExtrema(vectors[i], vectors[j]);
    if (eMinLat < minLat) minLat = eMinLat;
    if (eMaxLat > maxLat) maxLat = eMaxLat;
    pushEdgeLngIntervals(lngIntervals, boundary[i].lng, boundary[j].lng);
  }

  let touchesPole = false;
  if (maxLat >= 90 - POLE_EPS_DEG || isVectorInSphericalRing(NORTH_POLE, closedRing)) {
    maxLat = 90;
    touchesPole = true;
  }
  if (minLat <= -90 + POLE_EPS_DEG || isVectorInSphericalRing(SOUTH_POLE, closedRing)) {
    minLat = -90;
    touchesPole = true;
  }

  if (touchesPole) {
    return { bbox: [-180, minLat, 180, maxLat], touchesPole: true };
  }

  const [minLng, maxLng] = mergeLongitudeIntervals(lngIntervals);
  return { bbox: [minLng, minLat, maxLng, maxLat], touchesPole: false };
}

function validateBBox(bbox: BBox): void {
  if (!Array.isArray(bbox) || bbox.length !== 4) {
    throw new TypeError('BBox must be a 4-element tuple [minLng, minLat, maxLng, maxLat]');
  }
  const [minLng, minLat, maxLng, maxLat] = bbox;
  if (
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    throw new TypeError(`BBox coordinates must be finite numbers. Received [${bbox.join(', ')}]`);
  }
  if (minLat < -90 || maxLat > 90 || minLat > maxLat) {
    throw new RangeError(
      `Invalid BBox latitude bounds: minLat=${minLat}, maxLat=${maxLat} (expected -90 <= minLat <= maxLat <= 90)`
    );
  }
  if (minLng < -180 || minLng > 180 || maxLng < -180 || maxLng > 180) {
    throw new RangeError(
      `Invalid BBox longitude bounds: minLng=${minLng}, maxLng=${maxLng} (expected [-180, 180])`
    );
  }
}

/**
 * Builds a closed polygon ring for a non-wrapping bounding box with parallels
 * densified every <= PARALLEL_STEP_DEG so poleward edges stay close to true parallels.
 */
function buildBBoxRing(minLng: number, minLat: number, maxLng: number, maxLat: number): GeoCoord[] {
  const steps = Math.max(1, Math.ceil((maxLng - minLng) / PARALLEL_STEP_DEG));
  const ring: GeoCoord[] = [];

  // Bottom edge (west → east)
  for (let i = 0; i <= steps; i++) {
    const lng = i === steps ? maxLng : minLng + ((maxLng - minLng) * i) / steps;
    ring.push({ lat: minLat, lng });
  }
  // Top edge (east → west)
  for (let i = steps; i >= 0; i--) {
    const lng = i === 0 ? minLng : minLng + ((maxLng - minLng) * i) / steps;
    ring.push({ lat: maxLat, lng });
  }
  ring.push({ lat: minLat, lng: minLng });
  return ring;
}

/**
 * Computes the exact RFC 7946 bounding box `[minLng, minLat, maxLng, maxLat]` of a single
 * TriHex cell (primal triangle or dual Voronoi cell).
 *
 * Accounts for great-circle edge curvature (latitude bulge between vertices),
 * antimeridian crossings (`minLng > maxLng`), and pole containment (`[-180, 180]`).
 */
export function cellToBBox(id: TriHexId, mode?: 'triangle' | 'hexDual'): BBox {
  validateCellId(id);
  return boundaryBBox(boundaryForCell(id, mode)).bbox;
}

/**
 * Computes the minimum RFC 7946 bounding box `[minLng, minLat, maxLng, maxLat]` enclosing
 * a non-empty homogeneous set of TriHex cells.
 *
 * Uses the shortest circular longitude interval, returning `minLng > maxLng` when the
 * optimal bounding box crosses the antimeridian (±180°).
 *
 * @throws {RangeError} If `cells` is empty.
 * @throws {TypeError} If `cells` mixes primal and dual IDs or contains invalid IDs.
 */
export function cellsToBBox(cells: TriHexId[], mode?: 'triangle' | 'hexDual'): BBox {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError('cellsToBBox requires a non-empty array of TriHexId values');
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);

  let minLat = Infinity;
  let maxLat = -Infinity;
  let touchesPole = false;
  const lngIntervals: LngInterval[] = [];

  for (const id of cells) {
    const { bbox, touchesPole: cellPole } = boundaryBBox(boundaryForCell(id, mode));
    if (bbox[1] < minLat) minLat = bbox[1];
    if (bbox[3] > maxLat) maxLat = bbox[3];
    if (cellPole) {
      touchesPole = true;
    } else if (bbox[0] > bbox[2]) {
      lngIntervals.push([bbox[0], 180], [-180, bbox[2]]);
    } else {
      lngIntervals.push([bbox[0], bbox[2]]);
    }
  }

  if (touchesPole) {
    return [-180, minLat, 180, maxLat];
  }

  const [minLng, maxLng] = mergeLongitudeIntervals(lngIntervals);
  return [minLng, minLat, maxLng, maxLat];
}

/**
 * Computes the spherical centroid of a non-empty set of TriHex cells by taking the
 * normalized weighted sum of their 3D unit-sphere center vectors.
 *
 * Defaults to area weighting (`cellArea(id, 'rads2')`).
 *
 * @throws {RangeError} If `cells` is empty, weights are invalid, or the resultant vector cancels out.
 */
export function cellsToCentroid(cells: TriHexId[], options?: CellsToCentroidOptions): GeoCoord {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError('cellsToCentroid requires a non-empty array of TriHexId values');
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);

  const weights = options?.weights;
  if (Array.isArray(weights) && weights.length !== cells.length) {
    throw new RangeError(
      `Weights array length (${weights.length}) must match cells length (${cells.length})`
    );
  }

  let sx = 0;
  let sy = 0;
  let sz = 0;

  for (let i = 0; i < cells.length; i++) {
    const id = cells[i];
    let w: number;
    if (weights === undefined) {
      w = cellArea(id, 'rads2');
    } else if (Array.isArray(weights)) {
      w = weights[i];
    } else {
      w = weights.get(id) ?? 0;
    }

    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new RangeError(`Cell weight must be a finite non-negative number. Received ${w}`);
    }
    if (w === 0) continue;

    const center = isDualCellId(id) ? getHexDual(id).center : cellToLatLng(id);
    const v = geoToVector3D(center.lat, center.lng);
    sx += w * v[0];
    sy += w * v[1];
    sz += w * v[2];
  }

  const len = Math.hypot(sx, sy, sz);
  if (len < EPS) {
    throw new RangeError('Centroid is undefined (cell vectors cancel out or total weight is zero)');
  }

  return vector3DToGeo(normalize([sx, sy, sz]));
}

/**
 * Returns all primal TriHex cells covering an RFC 7946 bounding box `[minLng, minLat, maxLng, maxLat]`
 * at the given resolution.
 *
 * Handles antimeridian-wrapping boxes (`minLng > maxLng`) by splitting into eastern and western
 * halves and deduplicating the result. Defaults to `mode: 'intersects'`.
 */
export function bboxToCells(
  bbox: BBox,
  resolution: number,
  options?: RasterizePolygonOptions
): TriHexId[] {
  validateBBox(bbox);
  validateResolution(resolution);

  const [minLng, minLat, maxLng, maxLat] = bbox;
  const effectiveOptions: RasterizePolygonOptions = { mode: 'intersects', ...options };

  if (minLng <= maxLng) {
    return polygonToCells(
      buildBBoxRing(minLng, minLat, maxLng, maxLat),
      resolution,
      effectiveOptions
    );
  }

  const east = polygonToCells(
    buildBBoxRing(minLng, minLat, 180, maxLat),
    resolution,
    effectiveOptions
  );
  const west = polygonToCells(
    buildBBoxRing(-180, minLat, maxLng, maxLat),
    resolution,
    effectiveOptions
  );
  const merged = Array.from(new Set([...east, ...west]));
  merged.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return merged;
}

/**
 * Converts an array of TriHexIds into a validated `BigInt64Array` (all IDs are strictly
 * non-negative 63-bit integers, so the buffer maps zero-copy to Arrow/Parquet `int64`).
 */
export function cellsToBigInt64Array(cells: TriHexId[]): BigInt64Array {
  if (!Array.isArray(cells)) {
    throw new TypeError('cellsToBigInt64Array expects an array of TriHexId values');
  }
  const out = new BigInt64Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    validateCellId(cells[i]);
    out[i] = cells[i];
  }
  return out;
}

/**
 * Converts a `BigInt64Array` back into a validated array of TriHexIds.
 */
export function bigInt64ArrayToCells(arr: BigInt64Array): TriHexId[] {
  if (!(arr instanceof BigInt64Array)) {
    throw new TypeError('bigInt64ArrayToCells expects a BigInt64Array');
  }
  const out: TriHexId[] = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const id = arr[i];
    validateCellId(id);
    out[i] = id;
  }
  return out;
}

/**
 * Zero-allocation batch encoder: converts interleaved `[lat0, lng0, lat1, lng1, ...]` coordinates
 * in a `Float64Array` into a `BigInt64Array` of validated primal TriHexIds.
 *
 * Strictly validates `resolution` and every `(lat, lng)` pair. Optionally writes into a
 * caller-supplied `out` buffer of length >= `coords.length / 2`.
 */
export function latLngsToCells(
  coords: Float64Array,
  resolution: number,
  out?: BigInt64Array
): BigInt64Array {
  if (!(coords instanceof Float64Array) || (coords.length & 1) !== 0) {
    throw new TypeError(
      'latLngsToCells expects an even-length Float64Array of interleaved [lat, lng] pairs'
    );
  }
  validateResolution(resolution);

  const count = coords.length >>> 1;
  const result = out ?? new BigInt64Array(count);
  if (result.length < count) {
    throw new RangeError(
      `Output BigInt64Array length ${result.length} is smaller than point count ${count}`
    );
  }

  for (let i = 0; i < count; i++) {
    const lat = coords[i * 2];
    const lng = coords[i * 2 + 1];
    validateCoordinates(lat, lng);
    projectGeoToFaceScratch(lat, lng);
    const face = PROJ_SCRATCH[0];
    const mortonNum = barycentricToMortonInt(PROJ_SCRATCH[1], PROJ_SCRATCH[2], resolution);
    result[i] = PRIMAL_PREFIX[face * 16 + resolution] | BigInt(mortonNum);
  }

  return result;
}

/**
 * Zero-allocation batch decoder: converts primal or dual TriHexIds into interleaved
 * `[lat0, lng0, lat1, lng1, ...]` coordinates inside a `Float64Array`.
 *
 * Strictly validates every cell ID (including sign-guard and reserved padding bits).
 */
export function cellsToLatLngs(
  cells: BigInt64Array | readonly TriHexId[],
  out?: Float64Array
): Float64Array {
  const isTyped = cells instanceof BigInt64Array;
  if (!isTyped && !Array.isArray(cells)) {
    throw new TypeError('cellsToLatLngs expects a BigInt64Array or array of TriHexId values');
  }

  const count = cells.length;
  const result = out ?? new Float64Array(count * 2);
  if (result.length < count * 2) {
    throw new RangeError(
      `Output Float64Array length ${result.length} is smaller than required ${count * 2}`
    );
  }

  for (let i = 0; i < count; i++) {
    const id = cells[i];
    validateCellId(id);
    const hi = Number(id >> 32n);
    const lo = Number(id & LOW32_MASK);
    const face = (hi >>> 26) & 0x1f;
    const resolution = (hi >>> 22) & 0x0f;

    if ((hi & 0x200000) !== 0) {
      const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
      const J = (lo >>> 10) & 0xffff;
      const N = 1 << resolution;
      inverseProjectFromFaceInto(face, I / N, J / N, result, i * 2);
      continue;
    }

    let ax = 0;
    let ay = 0;
    let bx = 1;
    let by = 0;
    let cx = 0;
    let cy = 1;

    for (let r = resolution - 1; r >= 0; r--) {
      const quad = (lo >>> (r * 2)) & 3;
      const mabx = (ax + bx) * 0.5;
      const maby = (ay + by) * 0.5;
      const mbcx = (bx + cx) * 0.5;
      const mbcy = (by + cy) * 0.5;
      const mcax = (cx + ax) * 0.5;
      const mcay = (cy + ay) * 0.5;

      if (quad === 0) {
        bx = mabx;
        by = maby;
        cx = mcax;
        cy = mcay;
      } else if (quad === 1) {
        ax = mabx;
        ay = maby;
        cx = mbcx;
        cy = mbcy;
      } else if (quad === 2) {
        ax = mcax;
        ay = mcay;
        bx = mbcx;
        by = mbcy;
      } else {
        ax = mabx;
        ay = maby;
        bx = mbcx;
        by = mbcy;
        cx = mcax;
        cy = mcay;
      }
    }

    inverseProjectFromFaceInto(face, (ax + bx + cx) / 3, (ay + by + cy) / 3, result, i * 2);
  }

  return result;
}

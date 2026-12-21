import { bboxToCells, cellsToBBox } from '../bounds';
import { getHexDual, isDualCellId, isPrimalCellId, latLngToDualCell } from '../hex-dual';
import { geoToVector3D, projectToFace } from '../icosahedron';
import { getResolutionAvgEdgeLength } from '../spatial-metrics';
import { barycentricToMorton, cellToLatLng, packTriHexId } from '../triangle-quadtree';
import { BBox, TriHexId } from '../types';
import {
  validateCellId,
  validateHomogeneousType,
  validateResolution,
  validateSameResolution,
} from '../validation';

/**
 * Dependency-free synchronous raster abstraction used by `rasterToCells` and `zonalStats`.
 * Use the optional `trihex/raster` entry point to construct one from GeoTIFF or COG sources.
 */
export interface RasterSource {
  readonly width: number;
  readonly height: number;
  /**
   * Affine geotransform mapping pixel coordinates `(col, row)` to geographic `(lng, lat)`:
   *   `lng = x0 + col * dx + row * rx`
   *   `lat = y0 + col * ry + row * dy`
   * North-up rasters use `rx = 0, ry = 0, dy < 0`.
   */
  readonly geoTransform: readonly [number, number, number, number, number, number];
  /** Optional sentinel value ignored during aggregation (`NaN` and non-finite values are always ignored). */
  readonly noData?: number;
  /** Reads the pixel value at integer column `x ∈ [0, width)` and row `y ∈ [0, height)`. */
  read(x: number, y: number): number;
}

export type RasterAggregation = 'mean' | 'sum' | 'max' | 'min' | 'count';

export interface RasterToCellsOptions {
  /** Aggregation function applied to pixels falling in each cell. Defaults to `'mean'`. */
  agg?: RasterAggregation;
  /** Output cell lattice mode. Defaults to `'triangle'`. */
  mode?: 'triangle' | 'hexDual';
  /** Safety guard limiting the number of pixels scanned per call. Defaults to `4_000_000`. */
  maxPixels?: number;
}

export interface ZonalStatsOptions {
  /** Override representation mode ('triangle' | 'hexDual'); inferred from input IDs by default. */
  mode?: 'triangle' | 'hexDual';
  /** Safety guard limiting the number of pixels scanned per call. Defaults to `4_000_000`. */
  maxPixels?: number;
}

export interface ZonalStatsResult {
  readonly mean: number;
  readonly sum: number;
  readonly min: number;
  readonly max: number;
  readonly count: number;
}

interface Accumulator {
  sum: number;
  min: number;
  max: number;
  count: number;
}

const DEFAULT_MAX_PIXELS = 4_000_000;
const METERS_PER_DEG_LAT = 111_320;

function validateRaster(raster: RasterSource): void {
  if (!raster || typeof raster.read !== 'function') {
    throw new TypeError('Expected a RasterSource object with a read(x, y) function');
  }
  if (
    !Number.isInteger(raster.width) ||
    raster.width <= 0 ||
    !Number.isInteger(raster.height) ||
    raster.height <= 0
  ) {
    throw new RangeError(
      `Raster dimensions must be positive integers. Received ${raster.width}x${raster.height}`
    );
  }
  if (!Array.isArray(raster.geoTransform) || raster.geoTransform.length !== 6) {
    throw new TypeError('Raster geoTransform must be a 6-element numeric tuple');
  }
}

function isValidPixel(value: number, noData?: number): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (noData !== undefined && !Number.isNaN(noData) && value === noData) return false;
  return true;
}

function pixelToGeo(
  gt: readonly [number, number, number, number, number, number],
  col: number,
  row: number
): { lat: number; lng: number } {
  const lng = gt[0] + col * gt[1] + row * gt[2];
  const lat = gt[3] + col * gt[4] + row * gt[5];
  return { lat, lng };
}

function geoToPixel(
  gt: readonly [number, number, number, number, number, number],
  lat: number,
  lng: number
): { col: number; row: number } | null {
  const det = gt[1] * gt[5] - gt[2] * gt[4];
  if (Math.abs(det) < 1e-18) return null;
  const dx = lng - gt[0];
  const dy = lat - gt[3];
  return {
    col: (gt[5] * dx - gt[2] * dy) / det,
    row: (-gt[4] * dx + gt[1] * dy) / det,
  };
}

function normalizeLng(lng: number): number {
  let out = lng;
  while (out < -180) out += 360;
  while (out > 180) out -= 360;
  return out;
}

function encodePoint(
  lat: number,
  lng: number,
  resolution: number,
  mode: 'triangle' | 'hexDual'
): TriHexId {
  if (mode === 'hexDual') {
    return latLngToDualCell(lat, lng, resolution);
  }
  const vec = geoToVector3D(lat, lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}

function rasterBBox(raster: RasterSource): BBox {
  const corners = [
    pixelToGeo(raster.geoTransform, 0, 0),
    pixelToGeo(raster.geoTransform, raster.width, 0),
    pixelToGeo(raster.geoTransform, 0, raster.height),
    pixelToGeo(raster.geoTransform, raster.width, raster.height),
  ];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const c of corners) {
    if (c.lat < minLat) minLat = c.lat;
    if (c.lat > maxLat) maxLat = c.lat;
    if (c.lng < minLng) minLng = c.lng;
    if (c.lng > maxLng) maxLng = c.lng;
  }
  return [
    Math.max(-180, Math.min(180, minLng)),
    Math.max(-90, Math.min(90, minLat)),
    Math.max(-180, Math.min(180, maxLng)),
    Math.max(-90, Math.min(90, maxLat)),
  ];
}

function pixelSpacingMeters(raster: RasterSource): number {
  const mid = pixelToGeo(raster.geoTransform, raster.width * 0.5, raster.height * 0.5);
  const cosLat = Math.max(1e-6, Math.cos((mid.lat * Math.PI) / 180));
  const gt = raster.geoTransform;
  const dxDeg = Math.hypot(gt[1], gt[4]);
  const dyDeg = Math.hypot(gt[2], gt[5]);
  return Math.max(dxDeg * METERS_PER_DEG_LAT * cosLat, dyDeg * METERS_PER_DEG_LAT);
}

function updateAcc(acc: Accumulator, value: number): void {
  acc.sum += value;
  acc.count += 1;
  if (value < acc.min) acc.min = value;
  if (value > acc.max) acc.max = value;
}

function finalizeAcc(acc: Accumulator, agg: RasterAggregation): number {
  switch (agg) {
    case 'sum':
      return acc.sum;
    case 'min':
      return acc.min;
    case 'max':
      return acc.max;
    case 'count':
      return acc.count;
    case 'mean':
      return acc.sum / acc.count;
  }
}

/**
 * Resamples a geographic raster onto TriHex cells at the target resolution.
 *
 * When pixels are finer than (or comparable to) cells, every valid pixel center
 * is mapped into its enclosing cell and aggregated. When cells are finer than
 * pixels, the raster is sampled at each cell center inside the raster footprint.
 */
export function rasterToCells(
  raster: RasterSource,
  resolution: number,
  options: RasterToCellsOptions = {}
): Map<TriHexId, number> {
  validateRaster(raster);
  validateResolution(resolution);

  const agg: RasterAggregation = options.agg ?? 'mean';
  if (agg !== 'mean' && agg !== 'sum' && agg !== 'max' && agg !== 'min' && agg !== 'count') {
    throw new TypeError(`Unsupported raster aggregation "${String(agg)}"`);
  }
  const mode = options.mode ?? 'triangle';
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;

  const cellEdgeMeters = getResolutionAvgEdgeLength(resolution, 'm');
  const pxMeters = pixelSpacingMeters(raster);
  const accumulators = new Map<TriHexId, Accumulator>();

  const record = (id: TriHexId, value: number): void => {
    let acc = accumulators.get(id);
    if (!acc) {
      acc = { sum: 0, min: Infinity, max: -Infinity, count: 0 };
      accumulators.set(id, acc);
    }
    updateAcc(acc, value);
  };

  if (pxMeters <= cellEdgeMeters) {
    const totalPixels = raster.width * raster.height;
    if (totalPixels > maxPixels) {
      throw new RangeError(
        `rasterToCells: raster contains ${totalPixels.toLocaleString()} pixels, exceeding maxPixels (${maxPixels.toLocaleString()})`
      );
    }
    for (let y = 0; y < raster.height; y++) {
      for (let x = 0; x < raster.width; x++) {
        const value = raster.read(x, y);
        if (!isValidPixel(value, raster.noData)) continue;
        const { lat, lng } = pixelToGeo(raster.geoTransform, x + 0.5, y + 0.5);
        if (lat < -90 || lat > 90) continue;
        const id = encodePoint(lat, normalizeLng(lng), resolution, mode);
        record(id, value);
      }
    }
  } else {
    // Cells are finer than pixels: sample at cell centers across the raster footprint.
    const bbox = rasterBBox(raster);
    const primalCells = bboxToCells(bbox, resolution);
    const seen = new Set<TriHexId>();
    const candidates =
      mode === 'hexDual'
        ? primalCells.flatMap((c) => {
            const p = cellToLatLng(c);
            return [latLngToDualCell(p.lat, p.lng, resolution)];
          })
        : primalCells;

    for (const id of candidates) {
      if (seen.has(id)) continue;
      seen.add(id);
      const center = mode === 'hexDual' ? getHexDual(id).center : cellToLatLng(id);
      const px = geoToPixel(raster.geoTransform, center.lat, center.lng);
      if (!px) continue;
      const x = Math.floor(px.col);
      const y = Math.floor(px.row);
      if (x < 0 || x >= raster.width || y < 0 || y >= raster.height) continue;
      const value = raster.read(x, y);
      if (!isValidPixel(value, raster.noData)) continue;
      record(id, value);
    }
  }

  const out = new Map<TriHexId, number>();
  for (const [id, acc] of accumulators) {
    out.set(id, finalizeAcc(acc, agg));
  }
  return out;
}

/**
 * Computes summary zonal statistics (`mean`, `sum`, `min`, `max`, `count`) over
 * the union of the provided homogeneous, same-resolution TriHex cells.
 *
 * Returns `{ mean: NaN, sum: 0, min: NaN, max: NaN, count: 0 }` when no valid
 * raster pixels fall within the zone.
 */
export function zonalStats(
  cells: TriHexId[],
  raster: RasterSource,
  options: ZonalStatsOptions = {}
): ZonalStatsResult {
  validateRaster(raster);
  if (!Array.isArray(cells)) {
    throw new TypeError('zonalStats expects an array of TriHexId values');
  }
  if (cells.length === 0) {
    return { mean: NaN, sum: 0, min: NaN, max: NaN, count: 0 };
  }

  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  validateSameResolution(cells);

  const mode = options.mode ?? (isDualCellId(cells[0]) ? 'hexDual' : 'triangle');
  if (mode === 'hexDual' && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === 'triangle' && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }

  const resolution = Number((cells[0] >> 54n) & 0x0fn);
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const cellSet = new Set<TriHexId>(cells);
  const acc: Accumulator = { sum: 0, min: Infinity, max: -Infinity, count: 0 };

  const cellEdgeMeters = getResolutionAvgEdgeLength(resolution, 'm');
  const pxMeters = pixelSpacingMeters(raster);

  if (pxMeters > cellEdgeMeters) {
    // Cells are finer than pixels: sample once per unique cell center.
    for (const id of cellSet) {
      const center = mode === 'hexDual' ? getHexDual(id).center : cellToLatLng(id);
      const px = geoToPixel(raster.geoTransform, center.lat, center.lng);
      if (!px) continue;
      const x = Math.floor(px.col);
      const y = Math.floor(px.row);
      if (x < 0 || x >= raster.width || y < 0 || y >= raster.height) continue;
      const value = raster.read(x, y);
      if (isValidPixel(value, raster.noData)) {
        updateAcc(acc, value);
      }
    }
  } else {
    const bbox = cellsToBBox(cells, mode);
    const lngWindows: [number, number][] =
      bbox[0] <= bbox[2]
        ? [[bbox[0], bbox[2]]]
        : [
            [bbox[0], 180],
            [-180, bbox[2]],
          ];

    let totalWindowPixels = 0;
    const windows: { x0: number; x1: number; y0: number; y1: number }[] = [];

    for (const [wMinLng, wMaxLng] of lngWindows) {
      const corners = [
        geoToPixel(raster.geoTransform, bbox[1], wMinLng),
        geoToPixel(raster.geoTransform, bbox[1], wMaxLng),
        geoToPixel(raster.geoTransform, bbox[3], wMinLng),
        geoToPixel(raster.geoTransform, bbox[3], wMaxLng),
      ].filter((p): p is { col: number; row: number } => p !== null);
      if (corners.length === 0) continue;

      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.col))));
      const x1 = Math.min(raster.width - 1, Math.ceil(Math.max(...corners.map((p) => p.col))));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.row))));
      const y1 = Math.min(raster.height - 1, Math.ceil(Math.max(...corners.map((p) => p.row))));
      if (x0 > x1 || y0 > y1) continue;

      totalWindowPixels += (x1 - x0 + 1) * (y1 - y0 + 1);
      windows.push({ x0, x1, y0, y1 });
    }

    if (totalWindowPixels > maxPixels) {
      throw new RangeError(
        `zonalStats: pixel window contains ${totalWindowPixels.toLocaleString()} pixels, exceeding maxPixels (${maxPixels.toLocaleString()})`
      );
    }

    for (const win of windows) {
      for (let y = win.y0; y <= win.y1; y++) {
        for (let x = win.x0; x <= win.x1; x++) {
          const { lat, lng } = pixelToGeo(raster.geoTransform, x + 0.5, y + 0.5);
          if (lat < -90 || lat > 90) continue;
          const id = encodePoint(lat, normalizeLng(lng), resolution, mode);
          if (!cellSet.has(id)) continue;
          const value = raster.read(x, y);
          if (isValidPixel(value, raster.noData)) {
            updateAcc(acc, value);
          }
        }
      }
    }
  }

  if (acc.count === 0) {
    return { mean: NaN, sum: 0, min: NaN, max: NaN, count: 0 };
  }

  return {
    mean: acc.sum / acc.count,
    sum: acc.sum,
    min: acc.min,
    max: acc.max,
    count: acc.count,
  };
}

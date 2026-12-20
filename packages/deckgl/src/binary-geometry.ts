import {
  cellToBoundary,
  getHexDualBoundary,
  isDualCellId,
  stringToCell,
  TriHexId,
} from 'trihex';

export type RGBAColor = [number, number, number] | [number, number, number, number];

export interface BinaryPolygonData {
  /** Number of cells (polygons). */
  readonly length: number;
  /** Offset into the vertex array (in vertex units, NOT float indices) for each polygon, length = `length + 1`. */
  readonly startIndices: Uint32Array;
  /** Flat `[lng0, lat0, lng1, lat1, ...]` coordinate buffer. */
  readonly positions: Float64Array;
  /** Flat RGBA per-vertex color buffer (4 bytes per vertex) when `getFillColor` is provided. */
  readonly fillColors?: Uint8Array;
  /** Flat RGBA per-vertex line color buffer (4 bytes per vertex) when `getLineColor` is provided. */
  readonly lineColors?: Uint8Array;
  /** Flat per-vertex elevation buffer (1 float per vertex) when `getElevation` is provided. */
  readonly elevations?: Float32Array;
  /** Original cell IDs indexed by polygon index (for picking). */
  readonly cellIds: TriHexId[];
}

export interface BuildBinaryPolygonsOptions<DataT = TriHexId> {
  getCell?: (datum: DataT) => TriHexId | string;
  mode?: 'triangle' | 'hexDual';
  getFillColor?: (datum: DataT, index: number) => RGBAColor;
  getLineColor?: (datum: DataT, index: number) => RGBAColor;
  getElevation?: (datum: DataT, index: number) => number;
  cache?: BoundaryLRUCache;
}

/**
 * Unwraps a closed or open polygon's longitudes relative to its first vertex so
 * antimeridian-crossing cells render continuously without spanning ~360° across the map.
 */
export function unwrapAntimeridianRing(coords: { lat: number; lng: number }[]): Float64Array {
  const n = coords.length;
  const out = new Float64Array((n + 1) * 2);
  if (n === 0) return out;

  const refLng = coords[0].lng;
  for (let i = 0; i < n; i++) {
    let lng = coords[i].lng;
    while (lng - refLng > 180) lng -= 360;
    while (lng - refLng < -180) lng += 360;
    out[i * 2] = lng;
    out[i * 2 + 1] = coords[i].lat;
  }
  // Close ring exactly with vertex 0
  out[n * 2] = out[0];
  out[n * 2 + 1] = out[1];
  return out;
}

/**
 * O(1) LRU cache mapping `TriHexId` to precomputed antimeridian-unwrapped
 * closed boundary vertex arrays (`[lng0, lat0, ..., lng0, lat0]`).
 */
export class BoundaryLRUCache {
  private readonly map = new Map<TriHexId, Float64Array>();
  public readonly maxSize: number;

  constructor(maxSize = 200_000) {
    if (!Number.isInteger(maxSize) || maxSize < 0) {
      throw new RangeError(`cacheSize must be a non-negative integer. Received ${maxSize}`);
    }
    this.maxSize = maxSize;
  }

  public get size(): number {
    return this.map.size;
  }

  public get(id: TriHexId): Float64Array | undefined {
    const entry = this.map.get(id);
    if (entry === undefined) return undefined;
    // Refresh recency (Map iteration order is insertion order)
    this.map.delete(id);
    this.map.set(id, entry);
    return entry;
  }

  public set(id: TriHexId, boundary: Float64Array): void {
    if (this.maxSize === 0) return;
    if (this.map.has(id)) {
      this.map.delete(id);
    } else if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(id, boundary);
  }

  public clear(): void {
    this.map.clear();
  }
}

function defaultGetCell(d: unknown): TriHexId | string {
  return d as TriHexId | string;
}

function writeColor(buf: Uint8Array, vertexIndex: number, color: RGBAColor): void {
  const off = vertexIndex * 4;
  buf[off] = color[0];
  buf[off + 1] = color[1];
  buf[off + 2] = color[2];
  buf[off + 3] = color.length >= 4 ? color[3]! : 255;
}

/**
 * Packs TriHex cell boundaries directly into flat typed arrays consumable by
 * deck.gl's `SolidPolygonLayer` binary interface (zero GeoJSON object allocation).
 */
export function buildBinaryPolygons<DataT = TriHexId>(
  data: Iterable<DataT>,
  options: BuildBinaryPolygonsOptions<DataT> = {}
): BinaryPolygonData {
  const getCell = options.getCell ?? (defaultGetCell as (d: DataT) => TriHexId | string);
  const cache = options.cache;
  const items: DataT[] = [];
  const cellIds: TriHexId[] = [];
  const rings: Float64Array[] = [];
  let totalVertices = 0;

  for (const datum of data) {
    const raw = getCell(datum);
    const id = typeof raw === 'string' ? stringToCell(raw) : raw;
    const mode = options.mode ?? (isDualCellId(id) ? 'hexDual' : 'triangle');

    let ring = cache?.get(id);
    if (!ring) {
      const boundary = mode === 'hexDual' ? getHexDualBoundary(id) : cellToBoundary(id);
      ring = unwrapAntimeridianRing(boundary);
      cache?.set(id, ring);
    }

    items.push(datum);
    cellIds.push(id);
    rings.push(ring);
    totalVertices += ring.length / 2;
  }

  const count = items.length;
  const startIndices = new Uint32Array(count + 1);
  const positions = new Float64Array(totalVertices * 2);
  const fillColors = options.getFillColor ? new Uint8Array(totalVertices * 4) : undefined;
  const lineColors = options.getLineColor ? new Uint8Array(totalVertices * 4) : undefined;
  const elevations = options.getElevation ? new Float32Array(totalVertices) : undefined;

  let vertexOffset = 0;
  for (let i = 0; i < count; i++) {
    startIndices[i] = vertexOffset;
    const ring = rings[i];
    const vertCount = ring.length / 2;
    positions.set(ring, vertexOffset * 2);

    const datum = items[i];
    if (fillColors && options.getFillColor) {
      const c = options.getFillColor(datum, i);
      for (let v = 0; v < vertCount; v++) writeColor(fillColors, vertexOffset + v, c);
    }
    if (lineColors && options.getLineColor) {
      const c = options.getLineColor(datum, i);
      for (let v = 0; v < vertCount; v++) writeColor(lineColors, vertexOffset + v, c);
    }
    if (elevations && options.getElevation) {
      const e = options.getElevation(datum, i);
      elevations.fill(e, vertexOffset, vertexOffset + vertCount);
    }
    vertexOffset += vertCount;
  }
  startIndices[count] = vertexOffset;

  return { length: count, startIndices, positions, fillColors, lineColors, elevations, cellIds };
}

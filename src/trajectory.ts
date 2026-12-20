import { getCellNeighbors } from './adjacency';
import { getHexNeighbors, isDualCellId, latLngToDualCell } from './hex-dual';
import { geodesicDistance, geoToVector3D, projectToFace, slerp } from './icosahedron';
import { getResolutionCellRadius } from './rasterization';
import { barycentricToMorton, packTriHexId } from './triangle-quadtree';
import { GeoCoord, TriHexId } from './types';
import { validateCellId, validateCoordinates, validateResolution } from './validation';

const MAGIC = 0x54; // 'T'
const VERSION = 1;
const FLAG_DUAL = 1;

export interface TrajectoryPoint {
  lat: number;
  lng: number;
  /** Unix timestamp in milliseconds. */
  t: number;
}

export interface TrajectoryRun {
  cell: TriHexId;
  /** Inclusive enter timestamp in milliseconds. */
  tEnter: number;
  /** Inclusive exit timestamp in milliseconds. */
  tExit: number;
}

export interface EncodeTrajectoryOptions {
  /** Lattice mode: `'triangle'` (default) or `'hexDual'`. */
  mode?: 'triangle' | 'hexDual';
  /**
   * When `true` (default), linearly interpolates intermediate cells along each great-circle
   * segment (zero-gap routes, ideal for chain-code compression). Set `false` to preserve raw
   * GPS jumps via escape codes.
   */
  interpolate?: boolean;
}

class BitWriter {
  private readonly bytes: number[] = [];
  private current = 0;
  private bitCount = 0;

  writeBits(value: number, bits: number): void {
    for (let i = bits - 1; i >= 0; i--) {
      this.current = (this.current << 1) | ((value >>> i) & 1);
      this.bitCount++;
      if (this.bitCount === 8) {
        this.bytes.push(this.current);
        this.current = 0;
        this.bitCount = 0;
      }
    }
  }

  writeUint64(value: bigint): void {
    this.writeBits(Number((value >> 32n) & 0xffffffffn), 32);
    this.writeBits(Number(value & 0xffffffffn), 32);
  }

  finish(): Uint8Array {
    if (this.bitCount > 0) {
      this.bytes.push(this.current << (8 - this.bitCount));
    }
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private bytePos = 0;
  private bitPos = 0;

  constructor(
    private readonly data: Uint8Array,
    startOffset: number
  ) {
    this.bytePos = startOffset;
  }

  readBits(bits: number): number {
    let val = 0;
    for (let i = 0; i < bits; i++) {
      if (this.bytePos >= this.data.length) {
        throw new RangeError('Unexpected end of trajectory bitstream');
      }
      const bit = (this.data[this.bytePos] >>> (7 - this.bitPos)) & 1;
      val = (val << 1) | bit;
      this.bitPos++;
      if (this.bitPos === 8) {
        this.bitPos = 0;
        this.bytePos++;
      }
    }
    return val >>> 0;
  }

  readUint64(): bigint {
    const hi = BigInt(this.readBits(32));
    const lo = BigInt(this.readBits(32));
    return (hi << 32n) | lo;
  }

  alignedOffset(): number {
    return this.bitPos === 0 ? this.bytePos : this.bytePos + 1;
  }
}

function writeVarint(out: number[], value: bigint): void {
  if (value < 0n) {
    throw new RangeError(`Expected non-negative varint value, received ${value}`);
  }
  let v = value;
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
}

function writeZigZagVarint(out: number[], value: bigint): void {
  const zz = value >= 0n ? value << 1n : (-value << 1n) - 1n;
  writeVarint(out, zz);
}

function readVarint(buf: Uint8Array, state: { pos: number }): bigint {
  let result = 0n;
  let shift = 0n;
  while (true) {
    if (state.pos >= buf.length) {
      throw new RangeError('Unexpected end of trajectory varint stream');
    }
    const byte = buf[state.pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return result;
    }
    shift += 7n;
  }
}

function readZigZagVarint(buf: Uint8Array, state: { pos: number }): bigint {
  const zz = readVarint(buf, state);
  return (zz & 1n) === 0n ? zz >> 1n : -((zz >> 1n) + 1n);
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

function pointsToRuns(
  points: TrajectoryPoint[],
  resolution: number,
  mode: 'triangle' | 'hexDual',
  interpolate: boolean
): TrajectoryRun[] {
  const runs: TrajectoryRun[] = [];
  const pushCell = (cell: TriHexId, t: number): void => {
    const last = runs[runs.length - 1];
    if (last && last.cell === cell) {
      if (t > last.tExit) last.tExit = t;
      if (t < last.tEnter) last.tEnter = t;
    } else {
      runs.push({ cell, tEnter: t, tExit: t });
    }
  };

  const cellRadius = getResolutionCellRadius(resolution);
  const stepMeters = Math.max(2, cellRadius * 0.4);

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    validateCoordinates(p.lat, p.lng);
    if (typeof p.t !== 'number' || !Number.isFinite(p.t) || p.t < 0) {
      throw new RangeError(`Trajectory timestamp must be finite and non-negative. Received ${p.t}`);
    }

    if (interpolate && i > 0) {
      const prev = points[i - 1];
      const dist = geodesicDistance({ lat: prev.lat, lng: prev.lng }, { lat: p.lat, lng: p.lng });
      const steps = Math.min(2000, Math.floor(dist / stepMeters));
      if (steps > 1) {
        const v0 = geoToVector3D(prev.lat, prev.lng);
        const v1 = geoToVector3D(p.lat, p.lng);
        for (let s = 1; s < steps; s++) {
          const frac = s / steps;
          const v = slerp(v0, v1, frac);
          const len = Math.hypot(v[0], v[1], v[2]);
          const lat = Math.asin(Math.max(-1, Math.min(1, v[2] / len))) * (180 / Math.PI);
          const lng = Math.atan2(v[1] / len, v[0] / len) * (180 / Math.PI);
          const tInterp = Math.round(prev.t + (p.t - prev.t) * frac);
          pushCell(encodePoint(lat, lng, resolution, mode), tInterp);
        }
      }
    }

    pushCell(encodePoint(p.lat, p.lng, resolution, mode), Math.round(p.t));
  }

  return runs;
}

/**
 * Compresses an already run-length-encoded sequence of `TrajectoryRun` records into
 * a compact binary buffer using bit-packed neighbor chain codes (2 bits primal / 3 bits
 * dual per contiguous step, escape code for jumps) and delta-encoded LEB128 varints.
 */
export function compressRuns(runs: TrajectoryRun[]): Uint8Array {
  if (!Array.isArray(runs) || runs.length === 0) {
    throw new RangeError('compressRuns requires a non-empty array of TrajectoryRun values');
  }
  const first = runs[0];
  validateCellId(first.cell);
  const isDual = isDualCellId(first.cell);
  const res = Number((first.cell >> 54n) & 0x0fn);
  const symbolBits = isDual ? 3 : 2;
  const escapeSymbol = isDual ? 6 : 3;

  const header: number[] = [MAGIC, VERSION, isDual ? FLAG_DUAL : 0, res];
  const cellBytes = new Uint8Array(8);
  new DataView(cellBytes.buffer).setBigUint64(0, first.cell, false);
  header.push(...cellBytes);
  writeVarint(header, BigInt(Math.round(first.tEnter)));
  writeVarint(header, BigInt(runs.length));

  const bitWriter = new BitWriter();
  const timeBytes: number[] = [];
  writeVarint(timeBytes, BigInt(Math.round(first.tExit - first.tEnter)));

  for (let i = 1; i < runs.length; i++) {
    const prev = runs[i - 1];
    const curr = runs[i];
    validateCellId(curr.cell);
    const nbs = isDual ? getHexNeighbors(prev.cell) : getCellNeighbors(prev.cell);
    const edgeIdx = nbs.indexOf(curr.cell);
    if (edgeIdx >= 0 && edgeIdx < escapeSymbol) {
      bitWriter.writeBits(edgeIdx, symbolBits);
    } else {
      bitWriter.writeBits(escapeSymbol, symbolBits);
      bitWriter.writeUint64(curr.cell);
    }
    const gap = BigInt(Math.round(curr.tEnter - prev.tExit));
    const dwell = BigInt(Math.round(curr.tExit - curr.tEnter));
    writeZigZagVarint(timeBytes, gap);
    writeVarint(timeBytes, dwell);
  }

  const streamBytes = bitWriter.finish();
  const out = new Uint8Array(header.length + streamBytes.length + timeBytes.length);
  out.set(header, 0);
  out.set(streamBytes, header.length);
  out.set(timeBytes, header.length + streamBytes.length);
  return out;
}

/**
 * Encodes a timestamped GPS trajectory into a compact lossless binary buffer
 * (RLE + bit-packed neighbor chain codes + delta varints).
 */
export function encodeTrajectory(
  points: TrajectoryPoint[],
  resolution: number,
  options: EncodeTrajectoryOptions = {}
): Uint8Array {
  if (!Array.isArray(points) || points.length === 0) {
    throw new RangeError('encodeTrajectory requires a non-empty array of TrajectoryPoint values');
  }
  validateResolution(resolution);
  const mode = options.mode ?? 'triangle';
  const interpolate = options.interpolate ?? true;
  const runs = pointsToRuns(points, resolution, mode, interpolate);
  return compressRuns(runs);
}

/**
 * Decodes a binary trajectory buffer produced by `encodeTrajectory` / `compressRuns`
 * back into its exact `TrajectoryRun[]` sequence.
 */
export function decodeTrajectory(bytes: Uint8Array): TrajectoryRun[] {
  if (!(bytes instanceof Uint8Array) || bytes.length < 14) {
    throw new RangeError('Invalid trajectory buffer: too short');
  }
  if (bytes[0] !== MAGIC) {
    throw new Error(`Invalid trajectory magic byte: 0x${bytes[0].toString(16)} (expected 0x54)`);
  }
  if (bytes[1] !== VERSION) {
    throw new Error(`Unsupported trajectory format version: ${bytes[1]} (expected ${VERSION})`);
  }
  const isDual = (bytes[2] & FLAG_DUAL) !== 0;
  const symbolBits = isDual ? 3 : 2;
  const escapeSymbol = isDual ? 6 : 3;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const startCell = view.getBigUint64(4, false);
  validateCellId(startCell);

  const state = { pos: 12 };
  const t0 = Number(readVarint(bytes, state));
  const runCount = Number(readVarint(bytes, state));
  if (runCount <= 0) {
    throw new RangeError(`Invalid trajectory runCount: ${runCount}`);
  }

  const reader = new BitReader(bytes, state.pos);
  const cells: TriHexId[] = [startCell];
  for (let i = 1; i < runCount; i++) {
    const sym = reader.readBits(symbolBits);
    if (sym === escapeSymbol) {
      const jump = reader.readUint64();
      validateCellId(jump);
      cells.push(jump);
    } else {
      const nbs = isDual ? getHexNeighbors(cells[i - 1]) : getCellNeighbors(cells[i - 1]);
      if (sym >= nbs.length) {
        throw new RangeError(
          `Invalid neighbor chain index ${sym} for cell 0x${cells[i - 1].toString(16)}`
        );
      }
      cells.push(nbs[sym]);
    }
  }

  const timeState = { pos: reader.alignedOffset() };
  const dwell0 = Number(readVarint(bytes, timeState));
  const runs: TrajectoryRun[] = [{ cell: cells[0], tEnter: t0, tExit: t0 + dwell0 }];

  for (let i = 1; i < runCount; i++) {
    const gap = Number(readZigZagVarint(bytes, timeState));
    const dwell = Number(readVarint(bytes, timeState));
    const tEnter = runs[i - 1].tExit + gap;
    runs.push({ cell: cells[i], tEnter, tExit: tEnter + dwell });
  }

  return runs;
}

/**
 * Utility alias matching GeoCoord arrays for quick route-to-runs conversion.
 */
export function routeToGeoPoints(route: GeoCoord[], timestampsMs: number[]): TrajectoryPoint[] {
  if (route.length !== timestampsMs.length) {
    throw new RangeError('route and timestampsMs must have the same length');
  }
  return route.map((c, i) => ({ lat: c.lat, lng: c.lng, t: timestampsMs[i] }));
}

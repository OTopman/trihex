import { DEFAULT_SHARD_RESOLUTION, getSpatialShard } from './dispatch';
import { isDualCellId } from './hex-dual';
import { cellToString } from './serialization';
import { cellToChildrenRange, unpackTriHexId } from './triangle-quadtree';
import { CellRange, TriHexId } from './types';
import { validateCellId, validateResolution } from './validation';

export type TimeGranularity = '1s' | '10s' | '30s' | '1m' | '5m' | '15m' | '1h' | '1d';
export type SpaceTimeScheme = 'composite' | 'int128' | 'packed64';

export interface CompositeSpaceTimeKey {
  readonly cell: TriHexId;
  readonly bucket: bigint;
}

export interface SpaceTimeKeyOptions {
  /** Optional custom epoch offset (ms) subtracted before bucketing (used by `packed64` to extend range). Defaults to `0` (Unix epoch). */
  epochOffsetMs?: number;
}

export interface CompositeSpaceTimeRange {
  readonly scheme: 'composite';
  readonly cellRange: CellRange;
  readonly bucketStart: bigint;
  readonly bucketEnd: bigint;
}

export interface IntSpaceTimeRange {
  readonly scheme: 'int128' | 'packed64';
  readonly start: bigint;
  readonly end: bigint;
}

const GRANULARITY_MS: Record<TimeGranularity, bigint> = {
  '1s': 1_000n,
  '10s': 10_000n,
  '30s': 30_000n,
  '1m': 60_000n,
  '5m': 300_000n,
  '15m': 900_000n,
  '1h': 3_600_000n,
  '1d': 86_400_000n,
};

/**
 * Bit layout constants for the separate non-negative 63-bit `packed64` SpaceTimeKey.
 *
 *   Bit 63:     0 (Sign Guard — SQL BIGINT safe)
 *   Bits 61–62: 11 (SpaceTimeKey tag — disjoint from all valid TriHexIds because
 *               a TriHexId's face sits in bits 58–62 with max value 19 = 0b10011,
 *               so bits 61–62 = 11 implies face >= 24, always invalid!)
 *   Bits 56–60: 5 bits Face ID (0..19)
 *   Bits 52–55: 4 bits Resolution (0..11)
 *   Bits 30–51: 22 bits Primal Morton code (up to 2 * 11 = 22 bits)
 *   Bits 0–29:  30 bits Unsigned epoch bucket index (0 .. 2^30 - 1)
 */
export const SPACETIME_BIT_LAYOUT = {
  TAG_MASK: 0x3n << 61n,
  TAG_VALUE: 0x3n << 61n,
  FACE_SHIFT: 56n,
  FACE_MASK: 0x1fn,
  RES_SHIFT: 52n,
  RES_MASK: 0x0fn,
  MORTON_SHIFT: 30n,
  MORTON_MASK: (1n << 22n) - 1n,
  BUCKET_MASK: (1n << 30n) - 1n,
  MAX_PACKED_RESOLUTION: 11,
  MAX_PACKED_BUCKET: (1n << 30n) - 1n,
} as const;

const INT128_HEX_RE = /^(0x)?[0-9a-fA-F]{1,32}$/;
const UINT64_MASK = (1n << 64n) - 1n;

function resolveGranularityMs(granularity: TimeGranularity): bigint {
  const ms = GRANULARITY_MS[granularity];
  if (ms === undefined) {
    throw new TypeError(`Unsupported time granularity "${String(granularity)}"`);
  }
  return ms;
}

function toTimestampMs(ts: number | Date): bigint {
  const ms = ts instanceof Date ? ts.getTime() : ts;
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new TypeError(
      `Timestamp must be a finite number (Unix ms) or Date. Received ${String(ts)}`
    );
  }
  return BigInt(Math.floor(ms));
}

/**
 * Converts a Unix timestamp (ms) or `Date` into an integer epoch bucket for the given granularity.
 */
export function timeBucket(
  ts: number | Date,
  granularity: TimeGranularity,
  epochOffsetMs = 0
): bigint {
  const stepMs = resolveGranularityMs(granularity);
  const rawMs = toTimestampMs(ts);
  if (!Number.isFinite(epochOffsetMs) || epochOffsetMs < 0) {
    throw new RangeError(
      `epochOffsetMs must be a finite non-negative number. Received ${epochOffsetMs}`
    );
  }
  const adjusted = rawMs - BigInt(Math.floor(epochOffsetMs));
  if (adjusted < 0n) {
    throw new RangeError(`Timestamp ${rawMs} ms precedes epochOffsetMs ${epochOffsetMs} ms`);
  }
  return adjusted / stepMs;
}

/**
 * Converts a bucket index back to its inclusive start Unix timestamp in milliseconds.
 */
export function bucketStartMs(
  bucket: bigint,
  granularity: TimeGranularity,
  epochOffsetMs = 0
): number {
  if (typeof bucket !== 'bigint' || bucket < 0n) {
    throw new RangeError(`Bucket must be a non-negative bigint. Received ${String(bucket)}`);
  }
  const stepMs = resolveGranularityMs(granularity);
  return Number(bucket * stepMs + BigInt(Math.floor(epochOffsetMs)));
}

/**
 * Returns true if `id` carries the `packed64` SpaceTimeKey tag (bits 61–62 = 11, bit 63 = 0).
 * Always `false` for every valid `TriHexId` (since face <= 19 implies bits 61–62 < 11).
 */
export function isPackedSpaceTimeKey(id: unknown): id is bigint {
  return (
    typeof id === 'bigint' &&
    id >= 0n &&
    (id & (1n << 63n)) === 0n &&
    (id & SPACETIME_BIT_LAYOUT.TAG_MASK) === SPACETIME_BIT_LAYOUT.TAG_VALUE
  );
}

/**
 * Encodes a spatial cell ID and timestamp into a space-time key under the chosen scheme.
 *
 * - `'composite'` (default): `{ cell, bucket }` for SQL composite B-tree indexes.
 * - `'int128'`: `(cell << 64n) | bucket` (128-bit bigint) for Redis/Cassandra/KV stores.
 * - `'packed64'`: separate non-negative 63-bit tagged integer (primal res <= 11, 31-bit bucket).
 */
export function toSpaceTimeKey(
  cell: TriHexId,
  ts: number | Date,
  granularity: TimeGranularity,
  scheme?: 'composite',
  options?: SpaceTimeKeyOptions
): CompositeSpaceTimeKey;
export function toSpaceTimeKey(
  cell: TriHexId,
  ts: number | Date,
  granularity: TimeGranularity,
  scheme: 'int128' | 'packed64',
  options?: SpaceTimeKeyOptions
): bigint;
export function toSpaceTimeKey(
  cell: TriHexId,
  ts: number | Date,
  granularity: TimeGranularity,
  scheme: SpaceTimeScheme = 'composite',
  options: SpaceTimeKeyOptions = {}
): CompositeSpaceTimeKey | bigint {
  validateCellId(cell);
  const bucket = timeBucket(ts, granularity, options.epochOffsetMs ?? 0);

  if (scheme === 'composite') {
    return { cell, bucket };
  }

  if (scheme === 'int128') {
    if (bucket > UINT64_MASK) {
      throw new RangeError(`Time bucket ${bucket} exceeds 64-bit unsigned range for int128 scheme`);
    }
    return (cell << 64n) | bucket;
  }

  if (scheme === 'packed64') {
    if (isDualCellId(cell)) {
      throw new TypeError('packed64 SpaceTimeKey supports primal triangle cells only (res <= 11)');
    }
    const { face, resolution, morton } = unpackTriHexId(cell);
    if (resolution > SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION) {
      throw new RangeError(
        `packed64 SpaceTimeKey requires resolution <= ${SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION} (received ${resolution})`
      );
    }
    if (bucket > SPACETIME_BIT_LAYOUT.MAX_PACKED_BUCKET) {
      throw new RangeError(
        `Time bucket ${bucket} exceeds 30-bit capacity (${SPACETIME_BIT_LAYOUT.MAX_PACKED_BUCKET}) for packed64 scheme; use a coarser granularity or epochOffsetMs`
      );
    }
    return (
      SPACETIME_BIT_LAYOUT.TAG_VALUE |
      (BigInt(face) << SPACETIME_BIT_LAYOUT.FACE_SHIFT) |
      (BigInt(resolution) << SPACETIME_BIT_LAYOUT.RES_SHIFT) |
      (morton << SPACETIME_BIT_LAYOUT.MORTON_SHIFT) |
      bucket
    );
  }

  throw new TypeError(`Unsupported SpaceTimeKey scheme "${String(scheme)}"`);
}

/**
 * Decodes a space-time key back into its validated `{ cell, bucket }` components.
 */
export function fromSpaceTimeKey(
  key: CompositeSpaceTimeKey | bigint,
  scheme: SpaceTimeScheme = 'composite'
): CompositeSpaceTimeKey {
  if (scheme === 'composite') {
    if (!key || typeof key !== 'object') {
      throw new TypeError('Expected a CompositeSpaceTimeKey object { cell, bucket }');
    }
    validateCellId(key.cell);
    if (typeof key.bucket !== 'bigint' || key.bucket < 0n) {
      throw new RangeError(`Invalid time bucket ${String(key.bucket)}`);
    }
    return { cell: key.cell, bucket: key.bucket };
  }

  if (typeof key !== 'bigint' || key < 0n) {
    throw new TypeError(`Expected a non-negative bigint for "${scheme}" SpaceTimeKey`);
  }

  if (scheme === 'int128') {
    const cell = key >> 64n;
    const bucket = key & UINT64_MASK;
    validateCellId(cell);
    return { cell, bucket };
  }

  if (scheme === 'packed64') {
    if (!isPackedSpaceTimeKey(key)) {
      throw new RangeError(
        `Value 0x${(key as bigint).toString(16)} is not a valid packed64 SpaceTimeKey (bits 61–62 must be 11, bit 63 must be 0)`
      );
    }
    const face = Number((key >> SPACETIME_BIT_LAYOUT.FACE_SHIFT) & SPACETIME_BIT_LAYOUT.FACE_MASK);
    const resolution = Number(
      (key >> SPACETIME_BIT_LAYOUT.RES_SHIFT) & SPACETIME_BIT_LAYOUT.RES_MASK
    );
    const morton = (key >> SPACETIME_BIT_LAYOUT.MORTON_SHIFT) & SPACETIME_BIT_LAYOUT.MORTON_MASK;
    const bucket = key & SPACETIME_BIT_LAYOUT.BUCKET_MASK;

    if (face >= 20) {
      throw new RangeError(`packed64 SpaceTimeKey has invalid face ${face} (must be 0..19)`);
    }
    if (resolution > SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION) {
      throw new RangeError(
        `packed64 SpaceTimeKey has invalid resolution ${resolution} (must be 0..${SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION})`
      );
    }
    const cell = (BigInt(face) << 58n) | (BigInt(resolution) << 54n) | morton;
    validateCellId(cell);
    return { cell, bucket };
  }

  throw new TypeError(`Unsupported SpaceTimeKey scheme "${String(scheme)}"`);
}

/**
 * Serializes a 128-bit `int128` SpaceTimeKey to a canonical 32-character lowercase hex string.
 */
export function spaceTimeKeyToHex(key128: bigint): string {
  fromSpaceTimeKey(key128, 'int128');
  return key128.toString(16).padStart(32, '0');
}

/**
 * Parses a 32-character hex string back into a validated 128-bit `int128` SpaceTimeKey.
 */
export function hexToSpaceTimeKey(hexStr: string): bigint {
  if (typeof hexStr !== 'string' || !INT128_HEX_RE.test(hexStr.trim())) {
    throw new TypeError(`Invalid 128-bit SpaceTimeKey hex string: "${String(hexStr)}"`);
  }
  const clean = hexStr.trim();
  const key = BigInt(clean.startsWith('0x') ? clean : `0x${clean}`);
  fromSpaceTimeKey(key, 'int128');
  return key;
}

/**
 * Computes query range bounds covering a time window `[tStart, tEnd]` over a cell
 * (or descendant range for `composite`).
 */
export function spaceTimeRange(
  cell: TriHexId,
  targetResolution: number,
  tStart: number | Date,
  tEnd: number | Date,
  granularity: TimeGranularity,
  scheme: 'composite',
  options?: SpaceTimeKeyOptions
): CompositeSpaceTimeRange;
export function spaceTimeRange(
  cell: TriHexId,
  targetResolution: number,
  tStart: number | Date,
  tEnd: number | Date,
  granularity: TimeGranularity,
  scheme: 'int128' | 'packed64',
  options?: SpaceTimeKeyOptions
): IntSpaceTimeRange;
export function spaceTimeRange(
  cell: TriHexId,
  targetResolution: number,
  tStart: number | Date,
  tEnd: number | Date,
  granularity: TimeGranularity,
  scheme: SpaceTimeScheme = 'composite',
  options: SpaceTimeKeyOptions = {}
): CompositeSpaceTimeRange | IntSpaceTimeRange {
  validateCellId(cell);
  validateResolution(targetResolution);
  const bucketStart = timeBucket(tStart, granularity, options.epochOffsetMs ?? 0);
  const bucketEnd = timeBucket(tEnd, granularity, options.epochOffsetMs ?? 0);
  if (bucketEnd < bucketStart) {
    throw new RangeError(`tEnd bucket (${bucketEnd}) must be >= tStart bucket (${bucketStart})`);
  }

  if (scheme === 'composite') {
    const cellRange = cellToChildrenRange(cell, targetResolution);
    return { scheme: 'composite', cellRange, bucketStart, bucketEnd };
  }

  const start = toSpaceTimeKey(cell, tStart, granularity, scheme, options);
  const end = toSpaceTimeKey(cell, tEnd, granularity, scheme, options);
  return { scheme, start, end };
}

/**
 * Formats a Redis Cluster hash-tagged space-time key aligned with `src/dispatch.ts`:
 * `{cityId:shard}:st:{cellHex}:{bucket}`.
 */
export function formatSpaceTimeRedisKey(
  cityId: string,
  cellId: TriHexId,
  bucket: bigint,
  shardResolution = DEFAULT_SHARD_RESOLUTION
): string {
  validateCellId(cellId);
  if (typeof bucket !== 'bigint' || bucket < 0n) {
    throw new RangeError(`Bucket must be a non-negative bigint. Received ${String(bucket)}`);
  }
  const shard = getSpatialShard(cellId, shardResolution);
  return `{${cityId}:${shard}}:st:${cellToString(cellId)}:${bucket.toString(10)}`;
}

import { BIT_LAYOUT, TriHexId } from './types';

const HEX_STRING_REGEX = /^(0x)?[0-9a-fA-F]{1,16}$/;
const LOW32_MASK = 0xffffffffn;

/** Precomputed max 30-bit primal Morton integer per resolution (0..15). */
const MAX_MORTON_BY_RES = new Int32Array(16);
for (let r = 0; r < 16; r++) {
  MAX_MORTON_BY_RES[r] = r === 0 ? 0 : (1 << (r * 2)) - 1;
}

/** Precomputed BigInt prefixes `(face << 58n) | (res << 54n)` for primal packing (20 * 16). */
export const PRIMAL_PREFIX: readonly bigint[] = (() => {
  const arr = new Array<bigint>(20 * 16);
  for (let f = 0; f < 20; f++) {
    const fb = BigInt(f) << BIT_LAYOUT.FACE_SHIFT;
    for (let r = 0; r < 16; r++) {
      arr[f * 16 + r] = fb | (BigInt(r) << BIT_LAYOUT.RES_SHIFT);
    }
  }
  return arr;
})();

/** Precomputed BigInt prefixes `(face << 58n) | (res << 54n) | (1n << 53n)` for dual packing (20 * 16). */
export const DUAL_PREFIX: readonly bigint[] = (() => {
  const dualBit = 1n << 53n;
  return PRIMAL_PREFIX.map((p) => p | dualBit);
})();

/**
 * Validates whether an input value is a structurally valid 64-bit TriHexId.
 *
 * Strict validation rules:
 *  1. Must be a BigInt.
 *  2. Must be non-negative: id >= 0n (Bit 63 strictly 0).
 *  3. Must not exceed MAX_SIGNED_INT64 (0x7fffffffffffffffn).
 *  4. Face ID must be an integer between 0 and 19.
 *  5. Resolution must be an integer between 0 and 15.
 *  6. Morton code must strictly fit within (2 * resolution) bits.
 *  7. All unused/padding bits must be strictly zero (no phantom bits).
 */
export function validateCellId(id: unknown): asserts id is TriHexId {
  if (typeof id !== 'bigint') {
    throw new TypeError(`Expected BigInt for TriHexId, received ${typeof id}`);
  }

  if (id < 0n || id > BIT_LAYOUT.MAX_SIGNED_INT64) {
    throw new RangeError(
      `TriHexId 0x${id.toString(16)} is out of signed 63-bit range [0, 0x7fffffffffffffff]`
    );
  }

  // Split 63-bit integer once into 31-bit high word and 32-bit low word (pure SMI bit ops).
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK);

  const face = (hi >>> 26) & 0x1f;
  if (face >= BIT_LAYOUT.TOTAL_FACES) {
    throw new RangeError(
      `TriHexId 0x${id.toString(16)} has invalid face ${face} (must be 0..${BIT_LAYOUT.TOTAL_FACES - 1})`
    );
  }

  const resolution = (hi >>> 22) & 0x0f;

  if ((hi & 0x200000) !== 0) {
    // Dual cell (bit 53 === 1): reserved bits 42..52 sit in hi bits 10..20
    const reservedHigh = (hi >>> 10) & 0x7ff;
    if (reservedHigh !== 0) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has non-zero reserved padding bits 42..52 (0x${reservedHigh.toString(16)})`
      );
    }

    // Reserved bits 0..9 sit in lo bits 0..9
    const reservedLow = lo & 0x3ff;
    if (reservedLow !== 0) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has non-zero reserved padding bits 0..9 (0x${reservedLow.toString(16)})`
      );
    }

    const N = 1 << resolution;
    const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
    const J = (lo >>> 10) & 0xffff;
    if (I + J > N) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has invalid coordinates (${I}, ${J}) for resolution ${resolution} (N=${N})`
      );
    }
  } else {
    // Primal cell (bit 53 === 0): bits 32..52 (hi bits 0..20) must be 0, and lo <= maxMorton
    if ((hi & 0x1fffff) !== 0 || lo > MAX_MORTON_BY_RES[resolution]) {
      const lowerBits = id & ((1n << 54n) - 1n);
      const maxMortonForRes = BigInt(MAX_MORTON_BY_RES[resolution]);
      throw new RangeError(
        `TriHexId 0x${id.toString(16)} has non-zero reserved bits or Morton code 0x${lowerBits.toString(16)} exceeding resolution ${resolution} capacity (max 0x${maxMortonForRes.toString(16)})`
      );
    }
  }
}

/**
 * Non-throwing predicate checking whether an input is a valid TriHexId or hex string.
 */
export function isValidCell(input: unknown): input is TriHexId {
  try {
    let id: TriHexId;
    if (typeof input === 'string') {
      const clean = input.trim();
      if (!HEX_STRING_REGEX.test(clean)) return false;
      id = BigInt(clean.startsWith('0x') ? clean : `0x${clean}`);
    } else if (typeof input === 'bigint') {
      id = input;
    } else {
      return false;
    }

    validateCellId(id);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates geographic WGS84 latitude and longitude coordinates.
 */
export function validateCoordinates(lat: number, lng: number): void {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    throw new TypeError(`Coordinates must be finite numbers. Received lat=${lat}, lng=${lng}`);
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new RangeError(
      `Coordinates out of bounds: lat=${lat} (must be [-90, 90]), lng=${lng} (must be [-180, 180])`
    );
  }
}

/**
 * Validates grid resolution.
 */
export function validateResolution(resolution: number): void {
  if (
    typeof resolution !== 'number' ||
    !Number.isInteger(resolution) ||
    resolution < 0 ||
    resolution > BIT_LAYOUT.MAX_RESOLUTION
  ) {
    throw new RangeError(
      `Resolution ${resolution} is invalid. Must be an integer between 0 and ${BIT_LAYOUT.MAX_RESOLUTION}`
    );
  }
}

/**
 * Validates graph search radius.
 */
export function validateRadius(radius: number, maxRadius = 15): void {
  if (typeof radius !== 'number' || !Number.isInteger(radius)) {
    throw new TypeError(`Radius must be an integer. Received ${radius}`);
  }
  if (radius < 0) {
    throw new RangeError(`Radius must be non-negative. Received ${radius}`);
  }
  if (radius > maxRadius) {
    throw new RangeError(
      `Radius ${radius} exceeds maximum permitted limit (${maxRadius}) to prevent event-loop starvation`
    );
  }
}

/**
 * Validates that two cells or an array of cells share the exact same resolution.
 */
export function validateSameResolution(cells: TriHexId[]): void;
export function validateSameResolution(idA: TriHexId, idB: TriHexId): void;
export function validateSameResolution(idAOrCells: TriHexId | TriHexId[], idB?: TriHexId): void {
  if (Array.isArray(idAOrCells)) {
    if (idAOrCells.length <= 1) return;
    const firstRes = Number((idAOrCells[0] >> BIT_LAYOUT.RES_SHIFT) & 0x0fn);
    for (let i = 1; i < idAOrCells.length; i++) {
      const res = Number((idAOrCells[i] >> BIT_LAYOUT.RES_SHIFT) & 0x0fn);
      if (res !== firstRes) {
        throw new RangeError(
          `Resolution mismatch: cell 0x${idAOrCells[i].toString(16)} (res ${res}) and cell 0x${idAOrCells[0].toString(16)} (res ${firstRes}) must have identical resolutions`
        );
      }
    }
    return;
  }
  const idA = idAOrCells;
  const resA = Number((idA >> BIT_LAYOUT.RES_SHIFT) & 0x0fn);
  const resB = Number((idB! >> BIT_LAYOUT.RES_SHIFT) & 0x0fn);
  if (resA !== resB) {
    throw new RangeError(
      `Resolution mismatch: cell 0x${idA.toString(16)} (res ${resA}) and cell 0x${idB!.toString(16)} (res ${resB}) must have identical resolutions`
    );
  }
}

/**
 * Validates that two cells or an array of cells are of the same structural type (all primal or all dual).
 */
export function validateHomogeneousType(cells: TriHexId[]): void;
export function validateHomogeneousType(idA: TriHexId, idB: TriHexId): void;
export function validateHomogeneousType(idAOrCells: TriHexId | TriHexId[], idB?: TriHexId): void {
  if (Array.isArray(idAOrCells)) {
    if (idAOrCells.length <= 1) return;
    const firstIsDual = ((idAOrCells[0] >> 53n) & 1n) === 1n;
    for (let i = 1; i < idAOrCells.length; i++) {
      const isDual = ((idAOrCells[i] >> 53n) & 1n) === 1n;
      if (isDual !== firstIsDual) {
        throw new TypeError(
          `Cannot perform operation between heterogeneous cell types: cell 0x${idAOrCells[0].toString(16)} is ${firstIsDual ? 'dual' : 'primal'}, but cell 0x${idAOrCells[i].toString(16)} is ${isDual ? 'dual' : 'primal'}`
        );
      }
    }
    return;
  }
  const idA = idAOrCells;
  const isDualA = ((idA >> 53n) & 1n) === 1n;
  const isDualB = ((idB! >> 53n) & 1n) === 1n;
  if (isDualA !== isDualB) {
    throw new TypeError(
      `Cannot perform operation between heterogeneous cell types: cell 0x${idA.toString(16)} is ${isDualA ? 'dual' : 'primal'}, but cell 0x${idB!.toString(16)} is ${isDualB ? 'dual' : 'primal'}`
    );
  }
}

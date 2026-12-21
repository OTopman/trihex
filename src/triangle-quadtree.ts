import { inverseProjectFromFace } from './icosahedron';
import { BIT_LAYOUT, CellRange, GeoCoord, TriHexId } from './types';
import { PRIMAL_PREFIX, validateCellId, validateResolution } from './validation';

const LOW32_MASK = 0xffffffffn;

export type Point2D = [number, number];

/**
 * Encodes face, resolution, and Morton code into a 64-bit TriHexId (strictly 63-bit non-negative).
 * Performs strict validation and rejects invalid inputs without masking.
 */
export function packTriHexId(
  face: number,
  resolution: number,
  morton: bigint,
  _dualSector = 0,
  _topoCluster = 0
): TriHexId {
  if (
    typeof face !== 'number' ||
    !Number.isInteger(face) ||
    face < 0 ||
    face >= BIT_LAYOUT.TOTAL_FACES
  ) {
    throw new RangeError(
      `Face ${face} must be an integer between 0 and ${BIT_LAYOUT.TOTAL_FACES - 1}`
    );
  }
  if (
    typeof resolution !== 'number' ||
    !Number.isInteger(resolution) ||
    resolution < 0 ||
    resolution > BIT_LAYOUT.MAX_RESOLUTION
  ) {
    throw new RangeError(
      `Resolution ${resolution} must be an integer between 0 and ${BIT_LAYOUT.MAX_RESOLUTION}`
    );
  }
  if (typeof morton !== 'bigint') {
    throw new TypeError(`Morton code must be a BigInt, received ${typeof morton}`);
  }
  const maxMorton = resolution === 0 ? 0n : (1n << BigInt(resolution * 2)) - 1n;
  if (morton < 0n || morton > maxMorton) {
    throw new RangeError(
      `Morton code ${morton} is invalid for resolution ${resolution} (must be in [0, ${maxMorton}])`
    );
  }

  let id = 0n;
  id |= BigInt(face) << BIT_LAYOUT.FACE_SHIFT;
  id |= BigInt(resolution) << BIT_LAYOUT.RES_SHIFT;
  id |= morton << BIT_LAYOUT.MORTON_SHIFT;
  return id;
}

/**
 * Decodes a 64-bit TriHexId into its component fields.
 * Validates input and returns face, resolution, and morton code.
 */
export function unpackTriHexId(id: TriHexId): {
  face: number;
  resolution: number;
  morton: bigint;
  dualSector: number;
  topoCluster: number;
} {
  validateCellId(id);
  return {
    face: Number((id >> BIT_LAYOUT.FACE_SHIFT) & 0x1fn),
    resolution: Number((id >> BIT_LAYOUT.RES_SHIFT) & 0x0fn),
    morton: id & BIT_LAYOUT.MORTON_MASK,
    dualSector: 0,
    topoCluster: 0,
  };
}

/**
 * Zero-allocation 30-bit integer Morton computation from barycentric coordinates (u, v).
 */
export function barycentricToMortonInt(u: number, v: number, resolution: number): number {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  let mortonNum = 0;

  for (let r = 0; r < resolution; r++) {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const dx = u - ax;
    const dy = v - ay;

    const det = e1x * e2y - e1y * e2x;
    const wB = Math.abs(det) > 1e-15 ? (dx * e2y - dy * e2x) / det : 0;
    const wC = Math.abs(det) > 1e-15 ? (e1x * dy - e1y * dx) / det : 0;
    const wA = 1 - wB - wC;

    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;

    let quad = 3;
    if (wA >= 0.5) {
      quad = 0;
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (wB >= 0.5) {
      quad = 1;
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (wC >= 0.5) {
      quad = 2;
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      quad = 3;
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }

    mortonNum = (mortonNum << 2) | quad;
  }

  return mortonNum;
}

/**
 * Given barycentric coordinates (u, v) on a face, computes the 1:4 triangular
 * Morton code at the specified resolution (0 to 15).
 */
export function barycentricToMorton(
  u: number,
  v: number,
  resolution: number
): { morton: bigint; corners: [Point2D, Point2D, Point2D] } {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;

  // Max resolution is 15 -> 30 bits, fits strictly in an unboxed 32-bit signed SMI integer.
  let mortonNum = 0;

  for (let r = 0; r < resolution; r++) {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const dx = u - ax;
    const dy = v - ay;

    const det = e1x * e2y - e1y * e2x;
    const wB = Math.abs(det) > 1e-15 ? (dx * e2y - dy * e2x) / det : 0;
    const wC = Math.abs(det) > 1e-15 ? (e1x * dy - e1y * dx) / det : 0;
    const wA = 1 - wB - wC;

    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;

    let quad = 3;

    if (wA >= 0.5) {
      quad = 0;
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (wB >= 0.5) {
      quad = 1;
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (wC >= 0.5) {
      quad = 2;
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      quad = 3;
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }

    mortonNum = (mortonNum << 2) | quad;
  }

  return {
    morton: BigInt(mortonNum),
    corners: [
      [ax, ay],
      [bx, by],
      [cx, cy],
    ],
  };
}

/**
 * Pure-integer mapping from a 30-bit primal Morton code to scaled integer corners and grid cell
 * `(x, y, up)` on the N = 2^resolution face lattice (zero floating-point arithmetic).
 */
export function mortonToGridInt(
  morton: bigint,
  resolution: number
): {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  x: number;
  y: number;
  up: boolean;
} {
  const N = 1 << resolution;
  let ax = 0;
  let ay = 0;
  let bx = N;
  let by = 0;
  let cx = 0;
  let cy = N;
  const mortonNum = Number(morton);

  for (let r = resolution - 1; r >= 0; r--) {
    const quad = (mortonNum >>> (r * 2)) & 3;
    const mabx = (ax + bx) >> 1;
    const maby = (ay + by) >> 1;
    const mbcx = (bx + cx) >> 1;
    const mbcy = (by + cy) >> 1;
    const mcax = (cx + ax) >> 1;
    const mcay = (cy + ay) >> 1;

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

  const x = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx;
  const y = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy;
  const up = ax + bx + cx - 3 * x === 1;
  return { ax, ay, bx, by, cx, cy, x, y, up };
}

/**
 * Zero-allocation pure-integer decoding of a 30-bit primal Morton number into
 * packed `((x << 16) | (y << 1) | (up ? 1 : 0))` (safe up to res 15 where x, y < 32768).
 */
export function mortonNumToXYUpPacked(mortonNum: number, resolution: number): number {
  const N = 1 << resolution;
  let ax = 0;
  let ay = 0;
  let bx = N;
  let by = 0;
  let cx = 0;
  let cy = N;

  for (let r = resolution - 1; r >= 0; r--) {
    const quad = (mortonNum >>> (r * 2)) & 3;
    const mabx = (ax + bx) >> 1;
    const maby = (ay + by) >> 1;
    const mbcx = (bx + cx) >> 1;
    const mbcy = (by + cy) >> 1;
    const mcax = (cx + ax) >> 1;
    const mcay = (cy + ay) >> 1;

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

  const x = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx;
  const y = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy;
  const up = ax + bx + cx - 3 * x === 1 ? 1 : 0;
  return (x << 16) | (y << 1) | up;
}

/**
 * Pure-integer inverse mapping from face grid cell `(x, y, up)` to its exact 30-bit primal Morton code.
 */
export function gridToMortonInt(x: number, y: number, up: boolean, resolution: number): number {
  let cx = x;
  let cy = y;
  let cup = up;
  let morton = 0;

  for (let r = resolution - 1; r >= 0; r--) {
    const h = 1 << r;
    const z = cx + cy + (cup ? 0 : 1);
    let quad: number;
    if (z < h) {
      quad = 0;
    } else if (cx >= h) {
      quad = 1;
      cx -= h;
    } else if (cy >= h) {
      quad = 2;
      cy -= h;
    } else {
      quad = 3;
      const nx = z - h;
      const ny = h - 1 - cx;
      cx = nx;
      cy = ny;
      cup = !cup;
    }
    morton = (morton << 2) | quad;
  }

  return morton;
}

/**
 * Reconstructs the 3 corners in barycentric coordinates for a given Morton code and resolution.
 */
export function mortonToCorners(morton: bigint, resolution: number): [Point2D, Point2D, Point2D] {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  const mortonNum = Number(morton);

  for (let r = resolution - 1; r >= 0; r--) {
    const quad = (mortonNum >>> (r * 2)) & 3;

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

  return [
    [ax, ay],
    [bx, by],
    [cx, cy],
  ];
}

/**
 * Returns the parent TriHexId at a coarser resolution using exact bit-shift.
 */
export function cellToParent(id: TriHexId, targetResolution?: number): TriHexId {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;
  const targetRes = targetResolution ?? resolution - 1;

  validateResolution(targetRes);
  if (targetRes > resolution) {
    throw new RangeError(
      `Target resolution ${targetRes} must be <= current resolution ${resolution}`
    );
  }

  if ((hi & 0x200000) !== 0) {
    return packTriHexId(
      face,
      targetRes,
      (id & BIT_LAYOUT.MORTON_MASK) >> BigInt((resolution - targetRes) * 2)
    );
  }

  const lo = Number(id & LOW32_MASK);
  return PRIMAL_PREFIX[face * 16 + targetRes] | BigInt(lo >>> ((resolution - targetRes) * 2));
}

/**
 * Returns the exact 1D contiguous range [startId, endId] of all descendant cells
 * at a finer targetResolution for instant B-Tree SQL index scans.
 *
 * Guarantees dense interval: end - start + 1 == 4^(targetResolution - resolution)
 */
export function cellToChildrenRange(id: TriHexId, targetResolution: number): CellRange {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;

  validateResolution(targetResolution);
  if (targetResolution < resolution) {
    throw new RangeError(
      `Target resolution ${targetResolution} must be >= current resolution ${resolution}`
    );
  }

  const delta2 = (targetResolution - resolution) * 2;

  if ((hi & 0x200000) !== 0) {
    const shift = BigInt(delta2);
    const startMorton = (id & BIT_LAYOUT.MORTON_MASK) << shift;
    const endMorton = startMorton + (1n << shift) - 1n;
    return {
      start: packTriHexId(face, targetResolution, startMorton),
      end: packTriHexId(face, targetResolution, endMorton),
    };
  }

  const lo = Number(id & LOW32_MASK);
  const prefix = PRIMAL_PREFIX[face * 16 + targetResolution];
  const startMorton = lo << delta2;
  const endMorton = startMorton + ((1 << delta2) - 1);
  return {
    start: prefix | BigInt(startMorton),
    end: prefix | BigInt(endMorton),
  };
}

/**
 * Enumerates all immediate child cells at targetResolution (defaults to resolution + 1).
 */
export function cellToChildren(id: TriHexId, targetResolution?: number): TriHexId[] {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;
  const targetRes = targetResolution ?? resolution + 1;

  validateResolution(targetRes);
  if (targetRes < resolution) {
    throw new RangeError(
      `Target resolution ${targetRes} must be >= current resolution ${resolution}`
    );
  }

  if ((hi & 0x200000) !== 0) {
    const range = cellToChildrenRange(id, targetRes);
    const count = Number(range.end - range.start + 1n);
    const children = new Array<TriHexId>(count);
    let childId = range.start;
    for (let i = 0; i < count; i++) {
      children[i] = childId++;
    }
    return children;
  }

  const delta2 = (targetRes - resolution) * 2;
  const count = 1 << delta2;
  const lo = Number(id & LOW32_MASK);
  const prefix = PRIMAL_PREFIX[face * 16 + targetRes];
  const base = lo << delta2;
  const children = new Array<TriHexId>(count);
  for (let i = 0; i < count; i++) {
    children[i] = prefix | BigInt(base + i);
  }
  return children;
}

/**
 * Returns the center geographic coordinates (lat, lng) of any valid primal or dual TriHex cell.
 */
export function cellToLatLng(id: TriHexId): GeoCoord {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;

  // Dual Voronoi cell (mode bit 53 === 1): decode vertex (face, res, I, J) directly.
  if ((hi & 0x200000) !== 0) {
    const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
    const J = (lo >>> 10) & 0xffff;
    const N = 1 << resolution;
    return inverseProjectFromFace(face, I / N, J / N);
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

  return inverseProjectFromFace(face, (ax + bx + cx) / 3, (ay + by + cy) / 3);
}

/**
 * Returns the 3 boundary vertices of the triangular cell on the unit sphere
 */
export function cellToBoundary(id: TriHexId): [GeoCoord, GeoCoord, GeoCoord] {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;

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

  return [
    inverseProjectFromFace(face, ax, ay),
    inverseProjectFromFace(face, bx, by),
    inverseProjectFromFace(face, cx, cy),
  ];
}

/**
 * Canonical alias for cellToBoundary: returns the 3 boundary vertices of the triangular cell on the unit sphere.
 */
export const getCellBoundary = cellToBoundary;

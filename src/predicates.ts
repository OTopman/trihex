import { getCellNeighbors } from './adjacency';
import { getHexNeighbors, isDualCellId } from './hex-dual';
import {
  cellToBoundary,
  cellToChildrenRange,
  cellToParent,
  unpackTriHexId,
} from './triangle-quadtree';
import { TriHexId } from './types';
import { validateCellId, validateHomogeneousType, validateSameResolution } from './validation';

function coordKey(lat: number, lng: number): string {
  let n = lng;
  while (n < -180) n += 360;
  while (n >= 180) n -= 360;
  return `${lat.toFixed(7)},${n.toFixed(7)}`;
}

function primalBoundariesSharePoint(a: TriHexId, b: TriHexId): boolean {
  const bA = cellToBoundary(a);
  const bB = cellToBoundary(b);
  const setA = new Set(bA.map((c) => coordKey(c.lat, c.lng)));
  return bB.some((c) => setA.has(coordKey(c.lat, c.lng)));
}

/**
 * Returns `true` if `a` and `b` represent the exact same cell.
 */
export function cellEquals(a: TriHexId, b: TriHexId): boolean {
  validateCellId(a);
  validateCellId(b);
  return a === b;
}

/**
 * Returns `true` if cell `a` completely contains cell `b` (including `a === b`).
 *
 * For primal triangular cells, containment is **exact and integer-only** thanks to
 * congruent 1:4 quadtree subdivision. Dual Voronoi cells are not hierarchically nested,
 * so cross-resolution dual comparisons throw `RangeError`.
 */
export function cellContains(a: TriHexId, b: TriHexId): boolean {
  validateCellId(a);
  validateCellId(b);
  validateHomogeneousType(a, b);

  if (isDualCellId(a)) {
    validateSameResolution(a, b);
    return a === b;
  }

  if (a === b) return true;
  const ua = unpackTriHexId(a);
  const ub = unpackTriHexId(b);
  if (ua.resolution >= ub.resolution) {
    return false;
  }
  return cellToParent(b, ua.resolution) === a;
}

/**
 * Returns `true` if cell `a` lies completely within cell `b` (`cellContains(b, a)`).
 */
export function cellWithin(a: TriHexId, b: TriHexId): boolean {
  return cellContains(b, a);
}

/**
 * Returns `true` if cells `a` and `b` share interior area.
 *
 * Distinct cells at the same resolution have zero interior overlap, so for primal
 * cells this is exact and integer-only (`cellContains(a, b) || cellContains(b, a)`).
 */
export function cellIntersects(a: TriHexId, b: TriHexId): boolean {
  return cellContains(a, b) || cellContains(b, a);
}

/**
 * Returns `true` if cells `a` and `b` are disjoint in their interiors but share at
 * least one boundary edge or vertex.
 *
 * - Same-res dual cells: `true` iff `b` is in `getHexNeighbors(a)`.
 * - Same-res primal cells: `true` iff edge-adjacent (`getCellNeighbors`) or sharing a corner vertex.
 * - Cross-res primal cells: checks whether the finer cell touches any descendant of the coarser cell.
 */
export function cellTouches(a: TriHexId, b: TriHexId): boolean {
  validateCellId(a);
  validateCellId(b);
  validateHomogeneousType(a, b);

  if (cellIntersects(a, b)) {
    return false;
  }

  if (isDualCellId(a)) {
    validateSameResolution(a, b);
    return getHexNeighbors(a).includes(b);
  }

  const ua = unpackTriHexId(a);
  const ub = unpackTriHexId(b);

  if (ua.resolution === ub.resolution) {
    if (getCellNeighbors(a).includes(b)) {
      return true;
    }
    return primalBoundariesSharePoint(a, b);
  }

  // Cross-resolution primal: compare the finer cell's neighbors/boundary against the coarser cell's range.
  const [coarse, coarseRes, fine, fineRes] =
    ua.resolution < ub.resolution
      ? [a, ua.resolution, b, ub.resolution]
      : [b, ub.resolution, a, ua.resolution];

  const fineNbs = getCellNeighbors(fine);
  for (const nb of fineNbs) {
    if (cellToParent(nb, coarseRes) === coarse) {
      return true;
    }
  }

  // Check vertex touch along the coarse cell boundary by checking the coarse cell's vertices
  // against the fine cell's vertices.
  const range = cellToChildrenRange(coarse, fineRes);
  // Fast vertex test: a point on the boundary of `coarse` shared with `fine` either matches a
  // coarse vertex directly or lies on a coarse edge shared by a neighbor of `fine`.
  const coarseBounds = cellToBoundary(coarse);
  const fineBounds = cellToBoundary(fine);
  const coarseVerts = new Set(coarseBounds.map((c) => coordKey(c.lat, c.lng)));
  if (fineBounds.some((c) => coarseVerts.has(coordKey(c.lat, c.lng)))) {
    return true;
  }
  // Check exact edge-adjacent range membership for neighbors of fine vertices via nearby cells
  const fineNeighbors = getCellNeighbors(fine);
  for (const nb of fineNeighbors) {
    for (const nb2 of getCellNeighbors(nb)) {
      if (nb2 >= range.start && nb2 <= range.end && primalBoundariesSharePoint(nb2, fine)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns `true` if cells `a` and `b` neither intersect nor touch.
 */
export function cellDisjoint(a: TriHexId, b: TriHexId): boolean {
  return !cellIntersects(a, b) && !cellTouches(a, b);
}

/**
 * Returns `true` if any cell in `setA` intersects any cell in `setB`.
 * Supports compacted mixed-resolution primal sets without uncompacting.
 */
export function cellSetsIntersect(setA: TriHexId[], setB: TriHexId[]): boolean {
  if (!Array.isArray(setA) || !Array.isArray(setB)) {
    throw new TypeError('cellSetsIntersect expects two arrays of TriHexId values');
  }
  if (setA.length === 0 || setB.length === 0) {
    return false;
  }
  for (const id of setA) validateCellId(id);
  for (const id of setB) validateCellId(id);
  validateHomogeneousType([...setA, ...setB]);

  if (isDualCellId(setA[0])) {
    const lookup = new Set(setB);
    for (const a of setA) {
      validateSameResolution(a, setB[0]);
      if (lookup.has(a)) return true;
    }
    return false;
  }

  // Exact primal hierarchy check: index setB by ID and check ancestors of setA (and vice versa).
  const bSet = new Set(setB);
  const aSet = new Set(setA);
  for (const a of aSet) {
    if (bSet.has(a)) return true;
    const { resolution } = unpackTriHexId(a);
    for (let r = resolution - 1; r >= 0; r--) {
      if (bSet.has(cellToParent(a, r))) return true;
    }
  }
  for (const b of bSet) {
    const { resolution } = unpackTriHexId(b);
    for (let r = resolution - 1; r >= 0; r--) {
      if (aSet.has(cellToParent(b, r))) return true;
    }
  }
  return false;
}

/**
 * Returns `true` if a single cell `candidate` is covered by at least one cell in `set`.
 * Supports compacted mixed-resolution primal sets without uncompacting.
 */
export function cellSetContainsCell(set: TriHexId[], candidate: TriHexId): boolean {
  validateCellId(candidate);
  if (!Array.isArray(set) || set.length === 0) {
    return false;
  }
  for (const id of set) {
    validateCellId(id);
  }
  validateHomogeneousType([...set, candidate]);

  if (isDualCellId(candidate)) {
    validateSameResolution(set[0], candidate);
    return set.includes(candidate);
  }

  const lookup = new Set(set);
  if (lookup.has(candidate)) return true;
  const { resolution } = unpackTriHexId(candidate);
  for (let r = resolution - 1; r >= 0; r--) {
    if (lookup.has(cellToParent(candidate, r))) return true;
  }
  return false;
}

/**
 * Returns `true` if every cell in `inner` is contained within some cell of `outer`.
 * (For primal cells, exact for ancestor/descendant inclusion.)
 */
export function cellSetContains(outer: TriHexId[], inner: TriHexId[]): boolean {
  if (!Array.isArray(outer) || !Array.isArray(inner)) {
    throw new TypeError('cellSetContains expects two arrays of TriHexId values');
  }
  if (inner.length === 0) return true;
  if (outer.length === 0) return false;
  return inner.every((cell) => cellSetContainsCell(outer, cell));
}

import { getCellNeighbors, MAX_CELL_RING_RADIUS } from './adjacency';
import {
  getHexNeighbors,
  isDualCellId,
  MAX_HEX_RING_RADIUS,
  packDualCellId,
  resolveCanonicalDualVertex,
} from './hex-dual';
import { mortonNumToXYUpPacked } from './triangle-quadtree';
import { GridDistanceOptions, TriHexId } from './types';
import {
  validateCellId,
  validateHomogeneousType,
  validateRadius,
  validateSameResolution,
} from './validation';

const LOW32_MASK = 0xffffffffn;

/**
 * Returns concentric ring shells of primal triangular cells partitioned by graph distance.
 * Output is an array where result[k] contains the cells at exact graph distance k from origin.
 */
export function cellDiskDistances(originId: TriHexId, radius: number): TriHexId[][] {
  validateCellId(originId);
  validateRadius(radius, MAX_CELL_RING_RADIUS);

  const result: TriHexId[][] = [[originId]];
  if (radius === 0) return result;

  const visited = new Set<bigint>([originId]);
  let frontier: TriHexId[] = [originId];

  for (let distance = 1; distance <= radius; distance++) {
    const next: TriHexId[] = [];
    for (const cell of frontier) {
      for (const neighbour of getCellNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    result.push(next);
    frontier = next;
  }

  return result;
}

/**
 * Returns concentric ring shells of spherical Voronoi dual cells partitioned by graph distance.
 * Output is an array where result[k] contains the dual cells at exact graph distance k from origin.
 * For regular hexagonal regions: result[0].length = 1, result[1].length = 6, result[2].length = 12.
 */
export function hexRingDistances(originId: TriHexId, radius: number): TriHexId[][] {
  validateCellId(originId);
  validateRadius(radius, MAX_HEX_RING_RADIUS);

  const can = resolveCanonicalDualVertex(originId);
  const rootId = packDualCellId(can.face, can.resolution, can.I, can.J);

  const result: TriHexId[][] = [[rootId]];
  if (radius === 0) return result;

  const visited = new Set<bigint>([rootId]);
  let frontier: TriHexId[] = [rootId];

  for (let distance = 1; distance <= radius; distance++) {
    const next: TriHexId[] = [];
    for (const cell of frontier) {
      for (const neighbour of getHexNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    result.push(next);
    frontier = next;
  }

  return result;
}

/**
 * Computes the discrete topological grid distance (number of cell hops) between two cells.
 * Operates on both primal triangular meshes (3 neighbors/hop) and dual Voronoi meshes (5-6 neighbors/hop).
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the grid distance exceeds maxHops.
 */
export function gridDistance(
  origin: TriHexId,
  destination: TriHexId,
  options?: GridDistanceOptions
): number {
  validateCellId(origin);
  validateCellId(destination);
  validateHomogeneousType(origin, destination);
  validateSameResolution(origin, destination);

  if (origin === destination) {
    return 0;
  }

  const hiA = Number(origin >> 32n);
  const hiB = Number(destination >> 32n);
  const isDual = (hiA & 0x200000) !== 0;
  const maxHops = options?.maxHops ?? 500;

  // Provably exact O(1) same-face fast paths (open-interior boundary theorem):
  // Any path leaving the open interior of face `f` and returning must traverse at
  // least e(origin) + e(destination) hops to reach ∂f from both sides. Therefore,
  // whenever e(origin) >= 1, e(destination) >= 1, and dFlat <= e(origin) + e(destination),
  // no seam- or pentagon-crossing path can be strictly shorter than dFlat.
  const faceA = (hiA >>> 26) & 0x1f;
  const faceB = (hiB >>> 26) & 0x1f;
  const res = (hiA >>> 22) & 0x0f;

  if (faceA === faceB && res > 0) {
    const loA = Number(origin & LOW32_MASK);
    const loB = Number(destination & LOW32_MASK);
    const N = 1 << res;
    if (isDual) {
      const aI = ((hiA & 0x3ff) << 6) | (loA >>> 26);
      const aJ = (loA >>> 10) & 0xffff;
      const bI = ((hiB & 0x3ff) << 6) | (loB >>> 26);
      const bJ = (loB >>> 10) & 0xffff;
      const eA = Math.min(aI, aJ, N - aI - aJ);
      const eB = Math.min(bI, bJ, N - bI - bJ);
      if (eA >= 1 && eB >= 1) {
        const dI = aI - bI;
        const dJ = aJ - bJ;
        const dFlat = Math.max(Math.abs(dI), Math.abs(dJ), Math.abs(dI + dJ));
        if (dFlat <= eA + eB && dFlat <= maxHops) {
          return dFlat;
        }
      }
    } else {
      const pa = mortonNumToXYUpPacked(loA, res);
      const pb = mortonNumToXYUpPacked(loB, res);
      const ax = pa >>> 16;
      const ay = (pa >>> 1) & 0x7fff;
      const az = ax + ay + (1 - (pa & 1));
      const bx = pb >>> 16;
      const by = (pb >>> 1) & 0x7fff;
      const bz = bx + by + (1 - (pb & 1));
      const eA = Math.min(ax, ay, N - 1 - az);
      const eB = Math.min(bx, by, N - 1 - bz);
      if (eA >= 1 && eB >= 1) {
        const dFlat = Math.abs(ax - bx) + Math.abs(ay - by) + Math.abs(az - bz);
        if (dFlat <= eA + eB && dFlat <= maxHops) {
          return dFlat;
        }
      }
    }
  }

  const getNeighbors = isDual ? getHexNeighbors : getCellNeighbors;

  const forwardDistances = new Map<bigint, number>([[origin, 0]]);
  const backwardDistances = new Map<bigint, number>([[destination, 0]]);

  let forwardFrontier: TriHexId[] = [origin];
  let backwardFrontier: TriHexId[] = [destination];

  let forwardLevel = 0;
  let backwardLevel = 0;

  while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
    if (forwardLevel + backwardLevel >= maxHops) {
      throw new RangeError(
        `Grid distance between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`
      );
    }

    if (forwardFrontier.length <= backwardFrontier.length) {
      forwardLevel++;
      const nextFrontier: TriHexId[] = [];
      for (const curr of forwardFrontier) {
        const d = forwardDistances.get(curr)!;
        for (const nbr of getNeighbors(curr)) {
          const backD = backwardDistances.get(nbr);
          if (backD !== undefined) {
            return d + 1 + backD;
          }
          if (!forwardDistances.has(nbr)) {
            forwardDistances.set(nbr, d + 1);
            nextFrontier.push(nbr);
          }
        }
      }
      forwardFrontier = nextFrontier;
    } else {
      backwardLevel++;
      const nextFrontier: TriHexId[] = [];
      for (const curr of backwardFrontier) {
        const d = backwardDistances.get(curr)!;
        for (const nbr of getNeighbors(curr)) {
          const fwdD = forwardDistances.get(nbr);
          if (fwdD !== undefined) {
            return fwdD + 1 + d;
          }
          if (!backwardDistances.has(nbr)) {
            backwardDistances.set(nbr, d + 1);
            nextFrontier.push(nbr);
          }
        }
      }
      backwardFrontier = nextFrontier;
    }
  }

  throw new RangeError(
    `No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`
  );
}

/**
 * Computes the discrete shortest grid path of contiguous cells between origin and destination.
 * Operates on both primal triangular meshes and dual Voronoi meshes.
 * Returns an ordered array of cells starting with origin and ending with destination.
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the path length exceeds maxHops.
 */
export function gridPath(
  origin: TriHexId,
  destination: TriHexId,
  options?: GridDistanceOptions
): TriHexId[] {
  validateCellId(origin);
  validateCellId(destination);
  validateHomogeneousType(origin, destination);
  validateSameResolution(origin, destination);

  if (origin === destination) {
    return [origin];
  }

  const isDual = isDualCellId(origin);
  const getNeighbors = isDual ? getHexNeighbors : getCellNeighbors;
  const maxHops = options?.maxHops ?? 500;

  const originKey = origin.toString();
  const destKey = destination.toString();

  const forwardParents = new Map<string, TriHexId | null>([[originKey, null]]);
  const backwardParents = new Map<string, TriHexId | null>([[destKey, null]]);

  let forwardFrontier: TriHexId[] = [origin];
  let backwardFrontier: TriHexId[] = [destination];

  let forwardLevel = 0;
  let backwardLevel = 0;

  let meetingNodeA: TriHexId | null = null;
  let meetingNodeB: TriHexId | null = null;

  searchLoop: while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
    if (forwardLevel + backwardLevel >= maxHops) {
      throw new RangeError(
        `Grid path between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`
      );
    }

    if (forwardFrontier.length <= backwardFrontier.length) {
      forwardLevel++;
      const nextFrontier: TriHexId[] = [];
      for (const curr of forwardFrontier) {
        for (const nbr of getNeighbors(curr)) {
          const key = nbr.toString();
          if (backwardParents.has(key)) {
            meetingNodeA = curr;
            meetingNodeB = nbr;
            break searchLoop;
          }
          if (!forwardParents.has(key)) {
            forwardParents.set(key, curr);
            nextFrontier.push(nbr);
          }
        }
      }
      forwardFrontier = nextFrontier;
    } else {
      backwardLevel++;
      const nextFrontier: TriHexId[] = [];
      for (const curr of backwardFrontier) {
        for (const nbr of getNeighbors(curr)) {
          const key = nbr.toString();
          if (forwardParents.has(key)) {
            meetingNodeA = nbr;
            meetingNodeB = curr;
            break searchLoop;
          }
          if (!backwardParents.has(key)) {
            backwardParents.set(key, curr);
            nextFrontier.push(nbr);
          }
        }
      }
      backwardFrontier = nextFrontier;
    }
  }

  if (meetingNodeA === null || meetingNodeB === null) {
    throw new RangeError(
      `No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`
    );
  }

  // meetingNodeA is in forward tree, meetingNodeB is in backward tree
  // Reconstruct path from origin to meetingNodeA
  const pathForward: TriHexId[] = [];
  let currA: TriHexId | null = meetingNodeA;
  while (currA !== null) {
    pathForward.push(currA);
    currA = forwardParents.get(currA.toString()) ?? null;
  }
  pathForward.reverse();

  // Reconstruct path from meetingNodeB to destination
  const pathBackward: TriHexId[] = [];
  let currB: TriHexId | null = meetingNodeB;
  while (currB !== null) {
    pathBackward.push(currB);
    currB = backwardParents.get(currB.toString()) ?? null;
  }

  return [...pathForward, ...pathBackward];
}

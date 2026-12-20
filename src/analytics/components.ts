import { cellDisk, getCellNeighbors, MAX_CELL_RING_RADIUS } from '../adjacency';
import {
  getHexNeighbors,
  hexRing,
  isDualCellId,
  isPrimalCellId,
  MAX_HEX_RING_RADIUS,
} from '../hex-dual';
import { TriHexId } from '../types';
import {
  validateCellId,
  validateHomogeneousType,
  validateRadius,
  validateSameResolution,
} from '../validation';

export interface ConnectedComponentsOptions {
  /** Override representation mode ('triangle' | 'hexDual'); inferred from input IDs by default. */
  mode?: 'triangle' | 'hexDual';
  /** Ordering of returned components: ascending by minimum cell ID ('id', default) or descending by size ('size'). */
  sortBy?: 'id' | 'size';
}

export interface LatticePoint {
  cell: TriHexId;
  /** Optional non-negative weight contributed to this cell (defaults to 1). */
  weight?: number;
}

export interface LatticeDBSCANOptions {
  /** Neighborhood hop radius k (0 <= k <= 15). */
  k: number;
  /** Minimum total weight in a cell's k-disk to qualify as a core cell. */
  minPts: number;
  /** Override representation mode ('triangle' | 'hexDual'); inferred from input IDs by default. */
  mode?: 'triangle' | 'hexDual';
}

export interface LatticeDBSCANResult {
  /** Clusters of unique cell IDs, each sorted ascending by BigInt. */
  clusters: TriHexId[][];
  /** Non-core cells not reachable from any core cell, sorted ascending by BigInt. */
  noise: TriHexId[];
}

function resolveMode(cells: TriHexId[], mode?: 'triangle' | 'hexDual'): 'triangle' | 'hexDual' {
  const effectiveMode = mode ?? (isDualCellId(cells[0]) ? 'hexDual' : 'triangle');
  if (effectiveMode === 'hexDual') {
    if (!isDualCellId(cells[0])) {
      throw new TypeError(
        `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
      );
    }
  } else if (!isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }
  return effectiveMode;
}

function compareBigInt(a: TriHexId, b: TriHexId): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Partitions a set of homogeneous, same-resolution TriHex cells into connected
 * components over the discrete adjacency graph in O(N · degree) time using
 * disjoint-set union (union-find) with path compression and union by rank.
 *
 * Each component is sorted ascending by cell ID. By default components are sorted
 * ascending by their smallest cell ID (`sortBy: 'id'`), or descending by component
 * size (`sortBy: 'size'`).
 */
export function connectedComponents(
  cells: TriHexId[],
  options: ConnectedComponentsOptions = {}
): TriHexId[][] {
  if (!Array.isArray(cells)) {
    throw new TypeError('connectedComponents expects an array of TriHexId values');
  }
  if (cells.length === 0) {
    return [];
  }

  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  validateSameResolution(cells);
  const mode = resolveMode(cells, options.mode);

  const unique: TriHexId[] = [];
  const indexOf = new Map<TriHexId, number>();
  for (const id of cells) {
    if (!indexOf.has(id)) {
      indexOf.set(id, unique.length);
      unique.push(id);
    }
  }

  const n = unique.length;
  const parent = new Int32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };

  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) {
      parent[ra] = rb;
    } else if (rank[ra] > rank[rb]) {
      parent[rb] = ra;
    } else {
      parent[rb] = ra;
      rank[ra]++;
    }
  };

  for (let i = 0; i < n; i++) {
    const neighbors = mode === 'hexDual' ? getHexNeighbors(unique[i]) : getCellNeighbors(unique[i]);
    for (const nb of neighbors) {
      const j = indexOf.get(nb);
      if (j !== undefined) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, TriHexId[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let list = groups.get(root);
    if (!list) {
      list = [];
      groups.set(root, list);
    }
    list.push(unique[i]);
  }

  const components = Array.from(groups.values());
  for (const comp of components) {
    comp.sort(compareBigInt);
  }

  if (options.sortBy === 'size') {
    components.sort((a, b) => b.length - a.length || compareBigInt(a[0], b[0]));
  } else {
    components.sort((a, b) => compareBigInt(a[0], b[0]));
  }

  return components;
}

/**
 * Runs DBSCAN directly on the discrete TriHex adjacency graph using k-disk
 * neighborhoods (`cellDisk` for primal triangles, `hexRing` for dual Voronoi cells).
 *
 * Avoids O(N²) pairwise geodesic distance matrices by aggregating weights per
 * unique cell ID and expanding neighborhoods strictly over the lattice graph.
 */
export function latticeDBSCAN(
  points: LatticePoint[],
  options: LatticeDBSCANOptions
): LatticeDBSCANResult {
  if (!Array.isArray(points)) {
    throw new TypeError('latticeDBSCAN expects an array of LatticePoint objects');
  }
  if (
    typeof options.minPts !== 'number' ||
    !Number.isFinite(options.minPts) ||
    options.minPts <= 0
  ) {
    throw new RangeError(`minPts must be a finite positive number. Received ${options.minPts}`);
  }
  if (points.length === 0) {
    return { clusters: [], noise: [] };
  }

  const weightByCell = new Map<TriHexId, number>();
  const sampleIds: TriHexId[] = [];
  for (const pt of points) {
    validateCellId(pt.cell);
    const w = pt.weight ?? 1;
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new RangeError(`Point weight must be a finite non-negative number. Received ${w}`);
    }
    if (!weightByCell.has(pt.cell)) {
      sampleIds.push(pt.cell);
      weightByCell.set(pt.cell, w);
    } else {
      weightByCell.set(pt.cell, weightByCell.get(pt.cell)! + w);
    }
  }

  validateHomogeneousType(sampleIds);
  validateSameResolution(sampleIds);
  const mode = resolveMode(sampleIds, options.mode);
  const maxRadius = mode === 'hexDual' ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(options.k, maxRadius);

  const sortedCells = sampleIds.sort(compareBigInt);
  const neighborsCache = new Map<TriHexId, TriHexId[]>();
  const densityCache = new Map<TriHexId, number>();

  const getOccupiedNeighbors = (cell: TriHexId): { occupied: TriHexId[]; weightSum: number } => {
    const cached = neighborsCache.get(cell);
    if (cached !== undefined) {
      return { occupied: cached, weightSum: densityCache.get(cell)! };
    }
    const disk = mode === 'hexDual' ? hexRing(cell, options.k) : cellDisk(cell, options.k);
    const occupied: TriHexId[] = [];
    let weightSum = 0;
    for (const candidate of disk) {
      const w = weightByCell.get(candidate);
      if (w !== undefined) {
        occupied.push(candidate);
        weightSum += w;
      }
    }
    neighborsCache.set(cell, occupied);
    densityCache.set(cell, weightSum);
    return { occupied, weightSum };
  };

  const visited = new Set<TriHexId>();
  const assigned = new Set<TriHexId>();
  const clusters: TriHexId[][] = [];

  for (const cell of sortedCells) {
    if (visited.has(cell)) continue;
    visited.add(cell);

    const { occupied, weightSum } = getOccupiedNeighbors(cell);
    if (weightSum < options.minPts) {
      continue;
    }

    const cluster: TriHexId[] = [cell];
    assigned.add(cell);
    const queue: TriHexId[] = [...occupied];
    const inQueue = new Set<TriHexId>(occupied);
    let head = 0;

    while (head < queue.length) {
      const curr = queue[head++];
      if (!visited.has(curr)) {
        visited.add(curr);
        const nbInfo = getOccupiedNeighbors(curr);
        if (nbInfo.weightSum >= options.minPts) {
          for (const next of nbInfo.occupied) {
            if (!inQueue.has(next)) {
              inQueue.add(next);
              queue.push(next);
            }
          }
        }
      }
      if (!assigned.has(curr)) {
        assigned.add(curr);
        cluster.push(curr);
      }
    }

    cluster.sort(compareBigInt);
    clusters.push(cluster);
  }

  const noise = sortedCells.filter((c) => !assigned.has(c));
  clusters.sort((a, b) => compareBigInt(a[0], b[0]));

  return { clusters, noise };
}

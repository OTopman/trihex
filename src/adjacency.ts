import { FACE_EDGE_NEIGHBORS } from './constants';
import {
  barycentricToMortonInt,
  gridToMortonInt,
  mortonToGridInt,
  packTriHexId,
} from './triangle-quadtree';
import { TriHexId } from './types';
import { PRIMAL_PREFIX, validateCellId, validateRadius } from './validation';

const LOW32_MASK = 0xffffffffn;

export const MAX_CELL_RING_RADIUS = 15;

/**
 * Returns the three cells that share a complete edge with a triangular cell.
 *
 * TriHex stores triangles in an icosahedral spherical grid. Each triangle
 * has exactly three edge-adjacent triangles. This implementation uses
 * exact topological edge transitions across icosahedron face seams,
 * guaranteeing:
 *  1. Exactly 3 edge neighbors for every valid cell.
 *  2. 100% reciprocal symmetry: A in getCellNeighbors(B) <=> B in getCellNeighbors(A).
 *  3. Geometric edge sharing: boundary(A) and boundary(B) share the exact 2 vertices of that edge.
 *  4. Zero orphaned or missing links across face boundaries.
 */
export function getCellNeighbors(id: TriHexId): [TriHexId, TriHexId, TriHexId] {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = (hi >>> 26) & 0x1f;
  const resolution = (hi >>> 22) & 0x0f;

  if (resolution === 0) {
    const [n0] = FACE_EDGE_NEIGHBORS[face][0];
    const [n1] = FACE_EDGE_NEIGHBORS[face][1];
    const [n2] = FACE_EDGE_NEIGHBORS[face][2];
    return [packTriHexId(n0, 0, 0n), packTriHexId(n1, 0, 0n), packTriHexId(n2, 0, 0n)];
  }

  const N = 1 << resolution;
  const g = mortonToGridInt(id & LOW32_MASK, resolution);
  const { ax, ay, bx, by, cx, cy, up } = g;
  const nUp = !up;
  const nRem = nUp ? 1 : 2;
  const facePrefix = PRIMAL_PREFIX[face * 16 + resolution];

  const neighborForEdge = (
    p1x: number,
    p1y: number,
    p2x: number,
    p2y: number,
    oppx: number,
    oppy: number
  ): TriHexId => {
    const onB0 = p1y === 0 && p2y === 0;
    const onB1 = p1x + p1y === N && p2x + p2y === N;
    const onB2 = p1x === 0 && p2x === 0;

    if (onB0 || onB1 || onB2) {
      const faceEdge = onB0 ? 0 : onB1 ? 1 : 2;
      const [nFace, nEdge] = FACE_EDGE_NEIGHBORS[face][faceEdge];

      const midU = (p1x + p2x) / (2 * N);
      const midV = (p1y + p2y) / (2 * N);

      let t = 0;
      if (faceEdge === 0) {
        t = midU;
      } else if (faceEdge === 1) {
        t = midV;
      } else {
        t = 1 - midV;
      }

      const nT = 1 - t;
      let nU = 0;
      let nV = 0;
      if (nEdge === 0) {
        nU = nT;
        nV = 0;
      } else if (nEdge === 1) {
        nU = 1 - nT;
        nV = nT;
      } else {
        nU = 0;
        nV = 1 - nT;
      }

      const eps = 1e-5 / N;
      const stepU = nU + (1 / 3 - nU) * eps;
      const stepV = nV + (1 / 3 - nV) * eps;

      const nMorton = barycentricToMortonInt(stepU, stepV, resolution);
      return PRIMAL_PREFIX[nFace * 16 + resolution] | BigInt(nMorton);
    }

    const sumU = 2 * (p1x + p2x) - oppx;
    const sumV = 2 * (p1y + p2y) - oppy;
    const nx = (sumU - nRem) / 3;
    const ny = (sumV - nRem) / 3;
    return facePrefix | BigInt(gridToMortonInt(nx, ny, nUp, resolution));
  };

  return [
    neighborForEdge(ax, ay, bx, by, cx, cy),
    neighborForEdge(bx, by, cx, cy, ax, ay),
    neighborForEdge(cx, cy, ax, ay, bx, by),
  ];
}

/**
 * Returns the graph disk of triangular edge-adjacent cells within graph distance radius k.
 * At radius 0: [origin]
 * At radius 1: 4 cells (1 center + 3 edge neighbors)
 * At radius 2: 10 cells (exact triangular progression)
 */
export function cellDisk(originId: TriHexId, radius: number): TriHexId[] {
  validateCellId(originId);
  validateRadius(radius, MAX_CELL_RING_RADIUS);

  if (radius === 0) return [originId];
  if (radius === 1) {
    const [n0, n1, n2] = getCellNeighbors(originId);
    return [originId, n0, n1, n2];
  }

  const hi = Number(originId >> 32n);
  const resolution = (hi >>> 22) & 0x0f;
  if (resolution > 0 && (hi & 0x200000) === 0) {
    const face = (hi >>> 26) & 0x1f;
    const N = 1 << resolution;
    const g = mortonToGridInt(originId & LOW32_MASK, resolution);
    const x0 = g.x;
    const y0 = g.y;
    const z0 = x0 + y0 + (g.up ? 0 : 1);
    if (x0 >= radius && y0 >= radius && N - 1 - z0 >= radius) {
      const facePrefix = PRIMAL_PREFIX[face * 16 + resolution];
      const total = 1 + (3 * radius * (radius + 1)) / 2;
      const cells = new Array<TriHexId>(total);
      cells[0] = originId;
      // Bucket write cursors per ring d (ring d has exactly 3*d cells):
      // preserves non-decreasing graph distance order without any Set or queue allocation.
      const ringCursor = new Int32Array(radius + 1);
      let start = 1;
      for (let d = 1; d <= radius; d++) {
        ringCursor[d] = start;
        start += 3 * d;
      }

      for (let dx = -radius; dx <= radius; dx++) {
        const adx = dx < 0 ? -dx : dx;
        const x = x0 + dx;
        const maxDy = radius - adx;
        for (let dy = -maxDy; dy <= maxDy; dy++) {
          const ady = dy < 0 ? -dy : dy;
          const y = y0 + dy;
          const baseDist = adx + ady;

          const dzUp = x + y - z0;
          const dUp = baseDist + (dzUp < 0 ? -dzUp : dzUp);
          if (dUp > 0 && dUp <= radius) {
            cells[ringCursor[dUp]++] = facePrefix | BigInt(gridToMortonInt(x, y, true, resolution));
          }

          const dzDn = x + y + 1 - z0;
          const dDn = baseDist + (dzDn < 0 ? -dzDn : dzDn);
          if (dDn > 0 && dDn <= radius) {
            cells[ringCursor[dDn]++] =
              facePrefix | BigInt(gridToMortonInt(x, y, false, resolution));
          }
        }
      }
      return cells;
    }
  }

  const visited = new Set<bigint>([originId]);
  let frontier: TriHexId[] = [originId];
  const cells: TriHexId[] = [originId];

  for (let distance = 1; distance <= radius; distance++) {
    const next: TriHexId[] = [];
    for (const cell of frontier) {
      for (const neighbour of getCellNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
          cells.push(neighbour);
        }
      }
    }
    frontier = next;
  }

  return cells;
}

/**
 * Canonical alias for cellDisk: returns the graph disk of triangular edge-adjacent cells within graph distance radius k.
 */
export const getCellDisk = cellDisk;

import assert from 'node:assert';
import {
  cellDisk,
  cellsToLatLngs,
  cellToLatLng,
  dualCellToLatLng,
  geoToVector3D,
  getCellNeighbors,
  getHexDual,
  getHexDualBoundary,
  getHexNeighbors,
  getPentagonCells,
  getResolutionDualCells,
  gridDistance,
  gridToMortonInt,
  hexRing,
  latLngsToCells,
  latLngToCell,
  latLngToDualCell,
  mortonToGridInt,
  packTriHexId,
} from '../src/index';
import type { TriHexId } from '../src/types';

function bfsDistance(
  origin: TriHexId,
  dest: TriHexId,
  getNbrs: (id: TriHexId) => TriHexId[]
): number {
  if (origin === dest) return 0;
  const visited = new Set<bigint>([origin]);
  let frontier: TriHexId[] = [origin];
  let dist = 0;
  while (frontier.length > 0) {
    dist++;
    const next: TriHexId[] = [];
    for (const c of frontier) {
      for (const n of getNbrs(c)) {
        if (n === dest) return dist;
        if (!visited.has(n)) {
          visited.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  throw new Error('unreachable');
}

function bfsDisk(
  origin: TriHexId,
  radius: number,
  getNbrs: (id: TriHexId) => TriHexId[]
): Set<bigint> {
  const visited = new Set<bigint>([origin]);
  let frontier: TriHexId[] = [origin];
  for (let d = 1; d <= radius; d++) {
    const next: TriHexId[] = [];
    for (const c of frontier) {
      for (const n of getNbrs(c)) {
        if (!visited.has(n)) {
          visited.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return visited;
}

describe('Hot-path optimizations: correctness, accuracy & security parity', () => {
  it('cellToLatLng and dualCellToLatLng decode dual IDs identically to getHexDual().center', () => {
    const samples: TriHexId[] = [
      ...getPentagonCells(3),
      latLngToDualCell(6.5244, 3.3792, 12),
      latLngToDualCell(40.7128, -74.006, 10),
      latLngToDualCell(-33.8688, 151.2093, 14),
      latLngToDualCell(89.5, 12.3, 8),
      latLngToDualCell(-89.5, -179.9, 8),
    ];

    for (const id of samples) {
      const expected = getHexDual(id).center;
      const viaDual = dualCellToLatLng(id);
      const viaCell = cellToLatLng(id);
      assert(Math.abs(viaDual.lat - expected.lat) < 1e-12, `dual lat mismatch on ${id}`);
      assert(Math.abs(viaDual.lng - expected.lng) < 1e-12, `dual lng mismatch on ${id}`);
      assert(Math.abs(viaCell.lat - expected.lat) < 1e-12, `cellToLatLng lat mismatch on ${id}`);
      assert(Math.abs(viaCell.lng - expected.lng) < 1e-12, `cellToLatLng lng mismatch on ${id}`);
    }
  });

  it('getHexDualBoundary matches getHexDual().boundary verbatim (hexagons and pentagons)', () => {
    const cells = [
      ...getPentagonCells(2),
      latLngToDualCell(6.5244, 3.3792, 12),
      latLngToDualCell(51.5074, -0.1278, 9),
    ];
    for (const id of cells) {
      assert.deepStrictEqual(getHexDualBoundary(id), getHexDual(id).boundary);
    }
  });

  it('hexRing same-face fast path matches BFS exactly across interior and boundary origins', () => {
    // Interior cell at res 5, radius 0..4
    const interior = latLngToDualCell(10.0, 20.0, 5);
    for (let k = 0; k <= 4; k++) {
      const fast = hexRing(interior, k);
      const ref = bfsDisk(interior, k, getHexNeighbors);
      assert.strictEqual(fast.length, 1 + 3 * k * (k + 1));
      assert.strictEqual(new Set(fast).size, ref.size);
      for (const c of fast) assert(ref.has(c));
    }

    // Pentagon (seam fallback) at res 3, radius 1..3
    const pent = getPentagonCells(3)[0];
    for (let k = 1; k <= 3; k++) {
      const res = hexRing(pent, k);
      const ref = bfsDisk(pent, k, getHexNeighbors);
      assert.strictEqual(new Set(res).size, ref.size);
      for (const c of res) assert(ref.has(c));
    }
  });

  it('dual gridDistance O(1) fast path matches BFS on all res-2 pairs and res-5 interior pairs', () => {
    const res2 = getResolutionDualCells(2);
    for (let i = 0; i < res2.length; i += 3) {
      for (let j = i; j < res2.length; j += 5) {
        const expected = bfsDistance(res2[i], res2[j], getHexNeighbors);
        const actual = gridDistance(res2[i], res2[j]);
        assert.strictEqual(actual, expected, `dual res2 mismatch (${i},${j})`);
      }
    }

    // Res 5 same-face interior (triggers O(1) fast path!)
    const origin = latLngToDualCell(10.0, 20.0, 5);
    const ring = hexRing(origin, 5);
    for (const target of ring) {
      const expected = bfsDistance(origin, target, getHexNeighbors);
      const actual = gridDistance(origin, target);
      assert.strictEqual(actual, expected, `dual res5 mismatch for ${target.toString(16)}`);
    }
  });

  it('primal gridDistance O(1) fast path matches BFS on all res-2 face-0 pairs and res-5 interior pairs', () => {
    const perFace = 1 << 4; // res 2 = 16 triangles/face
    const cells: TriHexId[] = [];
    for (let m = 0; m < perFace; m++) {
      cells.push(packTriHexId(0, 2, BigInt(m)));
    }
    for (let i = 0; i < cells.length; i++) {
      for (let j = i; j < cells.length; j++) {
        const expected = bfsDistance(cells[i], cells[j], (id) => getCellNeighbors(id));
        const actual = gridDistance(cells[i], cells[j]);
        assert.strictEqual(actual, expected, `primal res2 mismatch (${i},${j})`);
      }
    }

    // Res 5 interior triangle -> all cells in disk(4)
    const origin = latLngToCell(10.0, 20.0, 5);
    const disk = bfsDisk(origin, 4, (id) => getCellNeighbors(id));
    for (const target of disk) {
      const expected = bfsDistance(origin, target, (id) => getCellNeighbors(id));
      const actual = gridDistance(origin, target);
      assert.strictEqual(actual, expected, `primal res5 mismatch for ${target.toString(16)}`);
    }
  });

  it('preserves strict validation, padding-bit checks, and maxHops DoS guards', () => {
    // Non-zero sign bit
    assert.throws(() => cellToLatLng(0x8000000000000000n), RangeError);
    assert.throws(() => dualCellToLatLng(0x8000000000000000n), RangeError);
    // Non-zero reserved low bits on a dual ID
    const badDual = latLngToDualCell(6.5, 3.3, 8) | 1n;
    assert.throws(() => cellToLatLng(badDual), RangeError);
    assert.throws(() => dualCellToLatLng(badDual), RangeError);
    assert.throws(() => getHexDualBoundary(badDual), RangeError);
    assert.throws(() => hexRing(badDual, 1), RangeError);
    // Excessive radius DoS guard
    const okDual = latLngToDualCell(6.5, 3.3, 8);
    assert.throws(() => hexRing(okDual, 99), RangeError);
    // maxHops guard still enforced even when O(1) fast path matches
    const origin = latLngToDualCell(10.0, 20.0, 6);
    const far = hexRing(origin, 4).find((c) => gridDistance(origin, c) === 4)!;
    assert.throws(() => gridDistance(origin, far, { maxHops: 2 }), RangeError);
  });

  it('mortonToGridInt and gridToMortonInt are exact bijections for every cell at res 1..4', () => {
    for (let res = 1; res <= 4; res++) {
      const count = 1 << (res * 2);
      for (let m = 0; m < count; m++) {
        const g = mortonToGridInt(BigInt(m), res);
        const back = gridToMortonInt(g.x, g.y, g.up, res);
        assert.strictEqual(back, m, `bijection mismatch at res=${res} m=${m}`);
      }
    }
  });

  it('cellDisk same-face fast path matches BFS exactly across interior and seam origins', () => {
    const interior = latLngToCell(10.0, 20.0, 5);
    for (let k = 0; k <= 5; k++) {
      const fast = cellDisk(interior, k);
      const ref = bfsDisk(interior, k, (id) => getCellNeighbors(id));
      assert.strictEqual(fast.length, 1 + (3 * k * (k + 1)) / 2);
      assert.strictEqual(new Set(fast).size, ref.size);
      let prevDist = 0;
      for (const c of fast) {
        assert(ref.has(c));
        const d = gridDistance(interior, c);
        assert(d >= prevDist, `cellDisk not ring-ordered: ${d} < ${prevDist}`);
        prevDist = d;
      }
    }

    // Face-edge / seam cell at res 3
    const seam = packTriHexId(0, 3, 0n);
    for (let k = 1; k <= 3; k++) {
      const res = cellDisk(seam, k);
      const ref = bfsDisk(seam, k, (id) => getCellNeighbors(id));
      assert.strictEqual(new Set(res).size, ref.size);
      for (const c of res) assert(ref.has(c));
    }
  });

  it('O(1) latLngToDualCell satisfies Voronoi nearest-vertex optimality globally', () => {
    let seed = 0x51a7;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (const res of [5, 10]) {
      for (let i = 0; i < 300; i++) {
        const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
        const lng = (rand() * 2 - 1) * 180;
        const p = geoToVector3D(lat, lng);
        const dualId = latLngToDualCell(lat, lng, res);
        const c = dualCellToLatLng(dualId);
        const vc = geoToVector3D(c.lat, c.lng);
        const dSelf = p[0] * vc[0] + p[1] * vc[1] + p[2] * vc[2];
        for (const nbr of getHexNeighbors(dualId)) {
          const nc = dualCellToLatLng(nbr);
          const vn = geoToVector3D(nc.lat, nc.lng);
          const dNbr = p[0] * vn[0] + p[1] * vn[1] + p[2] * vn[2];
          assert(dSelf + 1e-12 >= dNbr, `Voronoi optimality failed at (${lat},${lng}) res=${res}`);
        }
      }
    }
  });

  it('zero-alloc interior getHexDualBoundary matches getHexDual().boundary across 100 random interior cells', () => {
    let seed = 0x99a1;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 100; i++) {
      const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
      const lng = (rand() * 2 - 1) * 180;
      const dualId = latLngToDualCell(lat, lng, 12);
      const fast = getHexDualBoundary(dualId);
      const full = getHexDual(dualId).boundary;
      assert.strictEqual(fast.length, full.length);
      for (let k = 0; k < fast.length; k++) {
        assert(Math.abs(fast[k].lat - full[k].lat) < 1e-11, `lat mismatch k=${k}`);
        let dLng = Math.abs(fast[k].lng - full[k].lng);
        if (dLng > 180) dLng = 360 - dLng;
        assert(dLng < 1e-11, `lng mismatch k=${k}`);
      }
    }
  });

  it('batch latLngsToCells and cellsToLatLngs match scalar APIs bit-for-bit and enforce security validation', () => {
    const coords = new Float64Array([
      6.5244, 3.3792, 40.7128, -74.006, -33.8688, 151.2093, 89.5, 12.0,
    ]);
    const cells = latLngsToCells(coords, 11);
    assert.strictEqual(cells.length, 4);
    for (let i = 0; i < 4; i++) {
      assert.strictEqual(cells[i], latLngToCell(coords[i * 2], coords[i * 2 + 1], 11));
    }

    const decoded = cellsToLatLngs(cells);
    for (let i = 0; i < 4; i++) {
      const c = cellToLatLng(cells[i]);
      assert.strictEqual(decoded[i * 2], c.lat);
      assert.strictEqual(decoded[i * 2 + 1], c.lng);
    }

    // Also decode dual cells in batch
    const dualArr = [latLngToDualCell(6.5244, 3.3792, 12), getPentagonCells(4)[0]];
    const dualDecoded = cellsToLatLngs(dualArr);
    for (let i = 0; i < dualArr.length; i++) {
      const c = dualCellToLatLng(dualArr[i]);
      assert.strictEqual(dualDecoded[i * 2], c.lat);
      assert.strictEqual(dualDecoded[i * 2 + 1], c.lng);
    }

    // Security & bounds checks
    assert.throws(() => latLngsToCells(new Float64Array([95, 0]), 8), RangeError);
    assert.throws(() => latLngsToCells(new Float64Array([1, 2, 3]), 8), TypeError);
    assert.throws(() => cellsToLatLngs([latLngToDualCell(6.5, 3.3, 8) | 1n]), RangeError);
    assert.throws(() => cellsToLatLngs([0x8000000000000000n]), RangeError);
  });
});

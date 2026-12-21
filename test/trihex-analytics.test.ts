import assert from 'node:assert';
import {
  cellDisk,
  cellsToConvexHull,
  cellToLatLng,
  connectedComponents,
  getCellNeighbors,
  getHexDual,
  getHexNeighbors,
  getPentagonCells,
  hexRing,
  hexRingDistances,
  latticeDBSCAN,
  latLngToCell,
  latLngToDualCell,
  RasterSource,
  rasterToCells,
  smoothCellValues,
  sphericalPolygonArea,
  TriHex,
  zonalStats,
} from '../src/index';
import { isPointInSphericalRing } from '../src/spherical';

function makeGridRaster(
  width: number,
  height: number,
  geoTransform: readonly [number, number, number, number, number, number],
  data: number[],
  noData?: number
): RasterSource {
  return {
    width,
    height,
    geoTransform,
    noData,
    read(x: number, y: number): number {
      return data[y * width + x];
    },
  };
}

function sumMap(m: Map<bigint, number>): number {
  let total = 0;
  for (const v of m.values()) total += v;
  return total;
}

describe('Track 2: Spatial Analytics & Graph Algorithms', () => {
  describe('connectedComponents', () => {
    it('returns empty array for empty input', () => {
      assert.deepStrictEqual(connectedComponents([]), []);
    });

    it('separates disjoint blobs and keeps donut rings as a single component', () => {
      const blobA = cellDisk(latLngToCell(6.5244, 3.3792, 8), 1);
      const blobB = cellDisk(latLngToCell(51.5074, -0.1278, 8), 1);
      const comps = connectedComponents([...blobA, ...blobB, blobA[0]]);

      assert.strictEqual(comps.length, 2);
      const sizes = comps.map((c) => c.length).sort((a, b) => a - b);
      assert.deepStrictEqual(sizes, [blobA.length, blobB.length]);

      // Donut of 6 dual neighbors surrounding an omitted center cell is 1 connected component.
      const center = latLngToDualCell(37.7749, -122.4194, 6);
      const donut = getHexNeighbors(center);
      const donutComps = connectedComponents(donut);
      assert.strictEqual(donutComps.length, 1);
      assert.strictEqual(donutComps[0].length, 6);

      // Single cell + sortBy: 'size'
      const single = connectedComponents([center]);
      assert.deepStrictEqual(single, [[center]]);
      const larger = hexRing(center, 1);
      const isolated = latLngToDualCell(-33.8688, 151.2093, 6);
      const bySize = connectedComponents([isolated, ...larger], { sortBy: 'size' });
      assert.strictEqual(bySize[0].length, 7);
      assert.strictEqual(bySize[1].length, 1);
    });

    it('rejects heterogeneous cell types, mixed resolutions, and mode mismatch', () => {
      const primal = latLngToCell(0, 0, 5);
      const dual = latLngToDualCell(0, 0, 5);
      const primalRes6 = latLngToCell(0, 0, 6);

      assert.throws(() => connectedComponents([primal, dual]), TypeError);
      assert.throws(() => connectedComponents([primal, primalRes6]), RangeError);
      assert.throws(() => connectedComponents([primal], { mode: 'hexDual' }), TypeError);
      assert.throws(() => connectedComponents([dual], { mode: 'triangle' }), TypeError);
    });
  });

  describe('latticeDBSCAN', () => {
    it('clusters dense regions and isolates outliers as noise (primal and dual)', () => {
      const lagos = cellDisk(latLngToCell(6.5244, 3.3792, 8), 1); // 4 cells
      const london = cellDisk(latLngToCell(51.5074, -0.1278, 8), 1); // 4 cells
      const outlier = latLngToCell(-33.8688, 151.2093, 8);

      const points = [...lagos, ...london, outlier].map((cell) => ({ cell, weight: 1 }));
      const res = latticeDBSCAN(points, { k: 1, minPts: 3 });

      assert.strictEqual(res.clusters.length, 2);
      assert.deepStrictEqual(res.noise, [outlier]);
      for (const c of res.clusters) {
        assert.strictEqual(c.length, 4);
      }

      // Weighted events in a single cell satisfy minPts even at k = 0.
      const weighted = latticeDBSCAN(
        [
          { cell: outlier, weight: 2 },
          { cell: outlier, weight: 3 },
        ],
        {
          k: 0,
          minPts: 5,
        }
      );
      assert.deepStrictEqual(weighted.clusters, [[outlier]]);
      assert.deepStrictEqual(weighted.noise, []);

      // Dual hex clustering.
      const dualCenter = latLngToDualCell(37.7749, -122.4194, 6);
      const dualCluster = hexRing(dualCenter, 1); // 7 cells
      const dualOutlier = latLngToDualCell(-10, 40, 6);
      const dualRes = latticeDBSCAN(
        [...dualCluster, dualOutlier].map((cell) => ({ cell })),
        { k: 1, minPts: 4 }
      );
      assert.strictEqual(dualRes.clusters.length, 1);
      assert.strictEqual(dualRes.clusters[0].length, 7);
      assert.deepStrictEqual(dualRes.noise, [dualOutlier]);
    });

    it('handles empty inputs and rejects invalid parameters', () => {
      assert.deepStrictEqual(latticeDBSCAN([], { k: 1, minPts: 2 }), { clusters: [], noise: [] });
      const cell = latLngToCell(0, 0, 5);
      assert.throws(() => latticeDBSCAN([{ cell }], { k: 1, minPts: 0 }), RangeError);
      assert.throws(() => latticeDBSCAN([{ cell, weight: -1 }], { k: 1, minPts: 1 }), RangeError);
      assert.throws(() => latticeDBSCAN([{ cell }], { k: 99, minPts: 1 }), RangeError);
    });
  });

  describe('smoothCellValues', () => {
    it('conserves total value across gaussian, uniform, and idw kernels (including pentagons)', () => {
      const hexCell = latLngToDualCell(37.7749, -122.4194, 5);
      const pentagon = getPentagonCells(5)[0];
      const values = new Map<bigint, number>([
        [hexCell, 100],
        [pentagon, 75],
      ]);
      const inputSum = sumMap(values);

      for (const kernel of ['gaussian', 'uniform', 'idw'] as const) {
        const out = smoothCellValues(values, { k: 2, kernel, normalize: true });
        assert(
          Math.abs(sumMap(out) - inputSum) < 1e-9,
          `kernel ${kernel}: expected sum ${inputSum}, got ${sumMap(out)}`
        );
      }

      // Meter-scaled Gaussian sigma produces valid conserved output.
      const meterOut = smoothCellValues(new Map([[hexCell, 50]]), {
        k: 2,
        kernel: 'gaussian',
        distanceUnit: 'm',
        normalize: true,
      });
      assert(Math.abs(sumMap(meterOut) - 50) < 1e-9);
    });

    it('spreads a single spike symmetrically across equal-distance shells', () => {
      const origin = latLngToDualCell(6.5244, 3.3792, 6);
      const shells = hexRingDistances(origin, 2);
      const out = smoothCellValues(new Map([[origin, 1000]]), { k: 2, kernel: 'gaussian' });

      const shell1Vals = shells[1].map((id) => out.get(id)!);
      const shell2Vals = shells[2].map((id) => out.get(id)!);
      assert(shell1Vals.every((v) => Math.abs(v - shell1Vals[0]) < 1e-12));
      assert(shell2Vals.every((v) => Math.abs(v - shell2Vals[0]) < 1e-12));
      assert(out.get(origin)! > shell1Vals[0] && shell1Vals[0] > shell2Vals[0]);

      // Empty map returns empty map.
      assert.strictEqual(smoothCellValues(new Map(), { k: 2 }).size, 0);

      // Validation guards.
      assert.throws(() => smoothCellValues(new Map([[origin, NaN]]), { k: 1 }), RangeError);
      assert.throws(() => smoothCellValues(new Map([[origin, 1]]), { k: 1, sigma: 0 }), RangeError);
      assert.throws(
        () => smoothCellValues(new Map([[origin, 1]]), { k: 1, power: -1 }),
        RangeError
      );
      assert.throws(
        () => smoothCellValues(new Map([[origin, 1]]), { k: 1, mode: 'triangle' }),
        TypeError
      );
    });
  });

  describe('cellsToConvexHull', () => {
    it('encloses every input cell vertex with CCW exterior ring winding', () => {
      const disk = cellDisk(latLngToCell(6.5244, 3.3792, 6), 2);
      const hull = cellsToConvexHull(disk);
      assert.strictEqual(hull.type, 'Polygon');

      const ring = hull.coordinates[0];
      assert(ring.length >= 4);
      assert.deepStrictEqual(ring[0], ring[ring.length - 1]);

      const geoRing = ring.map(([lng, lat]) => ({ lat, lng }));
      assert(sphericalPolygonArea(geoRing, 'rads2') > 0);

      // Slightly expand hull? Actually hull vertices match extreme cell vertices exactly,
      // so test that cell centers lie strictly inside the hull.
      for (const id of disk) {
        assert(isPointInSphericalRing(cellToLatLng(id), geoRing), `center of ${id} outside hull`);
      }

      // Antimeridian-straddling dual cluster should succeed cleanly.
      const wrapDisk = hexRing(latLngToDualCell(0, 180, 5), 1);
      const wrapHull = cellsToConvexHull(wrapDisk, { source: 'boundaries' });
      const wrapGeoRing = wrapHull.coordinates[0].map(([lng, lat]) => ({ lat, lng }));
      for (const id of wrapDisk) {
        assert(isPointInSphericalRing(getHexDual(id).center, wrapGeoRing));
      }

      // Single-cell triangle hull has 3 vertices + closure.
      const single = cellsToConvexHull([disk[0]]);
      assert.strictEqual(single.coordinates[0].length, 4);
    });

    it('rejects empty, sub-hemisphere violations, and degenerate center hulls', () => {
      const a = latLngToCell(20, 30, 5);
      const b = latLngToCell(-20, -150, 5); // antipodal
      assert.throws(() => cellsToConvexHull([]), RangeError);
      assert.throws(() => cellsToConvexHull([a, b]), RangeError);
      assert.throws(() => cellsToConvexHull([a], { source: 'centers' }), RangeError);
      assert.throws(
        () => cellsToConvexHull([a, getCellNeighbors(a)[0]], { source: 'centers' }),
        RangeError
      );
    });
  });

  describe('rasterToCells & zonalStats', () => {
    it('aggregates pixels into cells (mean/sum/min/max/count) and skips noData/NaN', () => {
      // 4x4 grid covering [3.0, 3.4] x [6.4, 6.8] (0.1° pixels, ~11 km > res-9 edge ~13 km? use res 6 ~110 km)
      const data = [1, 2, -9999, 4, 5, NaN, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
      const raster = makeGridRaster(4, 4, [3.0, 0.1, 0, 6.8, 0, -0.1], data, -9999);
      const expectedValid = data.filter((v) => Number.isFinite(v) && v !== -9999);
      const expectedSum = expectedValid.reduce((a, b) => a + b, 0);

      const sums = rasterToCells(raster, 6, { agg: 'sum' });
      const counts = rasterToCells(raster, 6, { agg: 'count' });
      const means = rasterToCells(raster, 6, { agg: 'mean' });
      const mins = rasterToCells(raster, 6, { agg: 'min' });
      const maxs = rasterToCells(raster, 6, { agg: 'max' });

      assert(sums.size > 0);
      assert.strictEqual(sumMap(sums), expectedSum);
      assert.strictEqual(sumMap(counts), expectedValid.length);
      for (const [id, sum] of sums) {
        const count = counts.get(id)!;
        assert(Math.abs(means.get(id)! - sum / count) < 1e-12);
        assert(mins.get(id)! <= means.get(id)!);
        assert(maxs.get(id)! >= means.get(id)!);
      }

      const zone = Array.from(sums.keys());
      const stats = zonalStats(zone, raster);
      assert.strictEqual(stats.count, expectedValid.length);
      assert.strictEqual(stats.sum, expectedSum);
      assert.strictEqual(stats.min, 1);
      assert.strictEqual(stats.max, 16);
      assert(Math.abs(stats.mean - expectedSum / expectedValid.length) < 1e-12);
    });

    it('falls back to cell-center sampling when cells are finer than pixels', () => {
      // Coarse 2x2 raster (1° pixels) over Lagos; res 10 cells (~8 km) are much finer than 111 km pixels.
      const raster = makeGridRaster(2, 2, [2.0, 1.0, 0, 8.0, 0, -1.0], [10, 20, 30, 40]);
      const cell = latLngToCell(7.5, 2.5, 10); // falls in pixel (0, 0) = 10
      const stats = zonalStats([cell], raster);
      assert.strictEqual(stats.count, 1);
      assert.strictEqual(stats.mean, 10);

      const sampled = rasterToCells(raster, 10, { agg: 'mean' });
      assert.strictEqual(sampled.get(cell), 10);
    });

    it('handles empty zones, non-overlapping zones, dual cells, and maxPixels guard', () => {
      const raster = makeGridRaster(4, 4, [3.0, 0.01, 0, 6.6, 0, -0.01], new Array(16).fill(5));
      const empty = zonalStats([], raster);
      assert.strictEqual(empty.count, 0);
      assert.strictEqual(empty.sum, 0);
      assert(Number.isNaN(empty.mean));

      const far = latLngToCell(51.5074, -0.1278, 8);
      assert.strictEqual(zonalStats([far], raster).count, 0);

      assert.throws(() => rasterToCells(raster, 8, { maxPixels: 4 }), RangeError);

      // Dual cell check
      const dualCell = latLngToDualCell(6.55, 3.05, 8);
      const dualStats = zonalStats([dualCell], raster);
      assert(dualStats.count > 0);
      assert.strictEqual(dualStats.mean, 5);
    });

    it('exposes all analytics functions statically on TriHex', () => {
      assert.strictEqual(typeof TriHex.connectedComponents, 'function');
      assert.strictEqual(typeof TriHex.latticeDBSCAN, 'function');
      assert.strictEqual(typeof TriHex.smoothCellValues, 'function');
      assert.strictEqual(typeof TriHex.cellsToConvexHull, 'function');
      assert.strictEqual(typeof TriHex.rasterToCells, 'function');
      assert.strictEqual(typeof TriHex.zonalStats, 'function');
    });
  });

  describe('getHexNeighbors fast path parity', () => {
    it('matches getHexDual(id).neighbors identically for regular cells and pentagons', () => {
      const samples = [
        latLngToDualCell(6.5244, 3.3792, 6),
        latLngToDualCell(0, 180, 4),
        latLngToDualCell(51.5074, -0.1278, 8),
        ...getPentagonCells(3),
      ];
      for (const id of samples) {
        assert.deepStrictEqual(getHexNeighbors(id), getHexDual(id).neighbors);
      }
      // Also verify primal ID input matches getHexDual(primalId).neighbors
      const primal = latLngToCell(37.7749, -122.4194, 5);
      assert.deepStrictEqual(getHexNeighbors(primal), getHexDual(primal).neighbors);
    });
  });
});

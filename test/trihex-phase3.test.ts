import assert from 'node:assert';
import {
  cellArea,
  cellPerimeter,
  cellsToMultiPolygon,
  cellsToMultiPolygonFeature,
  cellToChildren,
  getHexDualBoundary,
  getHexNeighbors,
  getPentagonCells,
  getResolutionAvgArea,
  getResolutionAvgEdgeLength,
  isPentagon,
  latLngToCell,
  latLngToDualCell,
  sphericalExcess,
  TriHex,
} from '../src/index';

describe('Phase 3: Spherical Metrics & Spatial Dissolve Engine', () => {
  describe('Spherical Excess & Polygon Area Invariants', () => {
    it('computes exact solid angle of an octant of the sphere', () => {
      // 3 mutually orthogonal unit vectors forming an octant (1/8 of unit sphere)
      const v1: [number, number, number] = [1, 0, 0];
      const v2: [number, number, number] = [0, 1, 0];
      const v3: [number, number, number] = [0, 0, 1];

      const excess = sphericalExcess(v1, v2, v3);
      // Expected: 4*pi / 8 = pi / 2 ≈ 1.5707963267948966
      const expected = Math.PI / 2;
      assert(
        Math.abs(excess - expected) < 1e-12,
        `Expected excess ${expected}, received ${excess}`
      );
    });

    it('satisfies parent-child area conservation on primal triangles across resolutions', () => {
      // Quadtree triangles must strictly conserve spherical area: Area(parent) == sum(Area(children))
      const resolutions = [0, 1, 3, 6];

      for (const res of resolutions) {
        const parent = latLngToCell(37.7749, -122.4194, res);
        const parentAreaM2 = cellArea(parent, 'm2');
        const parentAreaKm2 = cellArea(parent, 'km2');
        const parentAreaRads = cellArea(parent, 'rads2');

        // Unit consistency checks
        assert(Math.abs(parentAreaM2 / 1e6 - parentAreaKm2) < 1e-6, 'km2 must equal m2 / 10^6');
        assert(parentAreaRads > 0, 'rads2 must be strictly positive');

        const children = cellToChildren(parent);
        assert.strictEqual(children.length, 4, 'Must have exactly 4 children');

        let childrenAreaSum = 0;
        for (const child of children) {
          childrenAreaSum += cellArea(child, 'm2');
        }

        const relativeError = Math.abs(childrenAreaSum - parentAreaM2) / parentAreaM2;
        assert(
          relativeError < 1e-6,
          `Resolution ${res}: Children area sum (${childrenAreaSum}) must match parent (${parentAreaM2}), rel error: ${relativeError}`
        );
      }
    });

    it('computes dual Voronoi cell areas and validates pentagons vs hexagons', () => {
      const res = 4;
      const regularCell = latLngToDualCell(37.7749, -122.4194, res);
      const pentagonCells = getPentagonCells(res);

      assert.strictEqual(isPentagon(regularCell), false, 'Expected regular hexagon');
      assert.strictEqual(isPentagon(pentagonCells[0]), true, 'Expected pentagonal singularity');

      const regularArea = cellArea(regularCell, 'm2');
      const pentagonArea = cellArea(pentagonCells[0], 'm2');

      assert(regularArea > 0, 'Hexagonal cell area must be positive');
      assert(pentagonArea > 0, 'Pentagon cell area must be positive');
      // In spherical icosahedral Voronoi tessellations (and H3 Goldberg polyhedra),
      // pentagonal singularities at vertices have 5 sectors and spherical compression,
      // resulting in area ~50-70% of regular hexagons.
      const ratio = pentagonArea / regularArea;
      assert(
        ratio > 0.45 && ratio < 0.75,
        `Pentagon area should be approximately 50-70% of regular hexagon, received ratio: ${ratio}`
      );
    });

    it('computes cell perimeter for primal and dual cells in meters and kilometers', () => {
      const primal = latLngToCell(37.7749, -122.4194, 6);
      const dual = latLngToDualCell(37.7749, -122.4194, 6);

      const primalPerimeterM = cellPerimeter(primal, 'm');
      const primalPerimeterKm = cellPerimeter(primal, 'km');
      assert(primalPerimeterM > 0, 'Primal perimeter must be positive');
      assert(
        Math.abs(primalPerimeterM / 1000 - primalPerimeterKm) < 1e-6,
        'km must equal meters / 1000'
      );

      const dualPerimeterM = cellPerimeter(dual, 'm');
      const dualPerimeterKm = cellPerimeter(dual, 'km');
      assert(dualPerimeterM > 0, 'Dual perimeter must be positive');
      assert(
        Math.abs(dualPerimeterM / 1000 - dualPerimeterKm) < 1e-6,
        'km must equal meters / 1000'
      );
    });

    it('provides analytical average area and edge length per resolution level', () => {
      for (let r = 0; r <= 8; r++) {
        const avgTriArea = getResolutionAvgArea(r, 'triangle', 'km2');
        const avgDualArea = getResolutionAvgArea(r, 'hexDual', 'km2');
        const avgEdgeLength = getResolutionAvgEdgeLength(r, 'km');

        assert(avgTriArea > 0, `Avg tri area at res ${r} must be positive`);
        assert(avgDualArea > 0, `Avg dual area at res ${r} must be positive`);
        assert(avgEdgeLength > 0, `Avg edge length at res ${r} must be positive`);

        // Edge length must approximately halve at each resolution
        if (r > 0) {
          const prevEdgeLength = getResolutionAvgEdgeLength(r - 1, 'km');
          const edgeRatio = prevEdgeLength / avgEdgeLength;
          assert(
            Math.abs(edgeRatio - 2.0) < 1e-6,
            `Edge length must halve per resolution, ratio: ${edgeRatio}`
          );
        }
      }
    });
  });

  describe('Spatial Boundary Dissolve (cellsToMultiPolygon)', () => {
    it('returns empty MultiPolygon for empty cell input', () => {
      const result = cellsToMultiPolygon([]);
      assert.strictEqual(result.type, 'MultiPolygon');
      assert.strictEqual(result.coordinates.length, 0);
    });

    it('dissolves a single cell into a single polygon identical to its boundary', () => {
      const cell = latLngToDualCell(37.7749, -122.4194, 6);
      const multiPoly = cellsToMultiPolygon([cell]);

      assert.strictEqual(multiPoly.type, 'MultiPolygon');
      assert.strictEqual(multiPoly.coordinates.length, 1);
      const polygon = multiPoly.coordinates[0];
      assert.strictEqual(polygon.length, 1, 'Should have 1 exterior ring and 0 holes');

      const ring = polygon[0];
      const dualBoundary = getHexDualBoundary(cell);
      // Ring has dualBoundary.length + 1 points (closed ring)
      assert.strictEqual(ring.length, dualBoundary.length + 1);
      // Check ring is closed (first coord === last coord)
      assert.strictEqual(ring[0][0], ring[ring.length - 1][0]);
      assert.strictEqual(ring[0][1], ring[ring.length - 1][1]);
    });

    it('dissolves two adjacent cells by cancelling their shared internal edge', () => {
      const cellA = latLngToDualCell(37.7749, -122.4194, 6);
      const neighbors = getHexNeighbors(cellA);
      const cellB = neighbors[0];

      // Two hexagons share 1 edge (2 vertices).
      // Each hexagon has 6 edges.
      // Combined boundary should have (6 - 1) + (6 - 1) = 10 edges (11 points closed).
      const multiPoly = cellsToMultiPolygon([cellA, cellB]);
      assert.strictEqual(multiPoly.coordinates.length, 1);
      const polygon = multiPoly.coordinates[0];
      assert.strictEqual(polygon.length, 1, 'No holes expected');
      assert.strictEqual(polygon[0].length, 11, 'Expected 10-sided polygon with closure point');
    });

    it('correctly dissolves a donut of cells producing an exterior ring and a hole', () => {
      const center = latLngToDualCell(37.7749, -122.4194, 6);
      // The 6 neighbors of center form a ring surrounding the empty center cell
      const donutCells = getHexNeighbors(center);
      assert.strictEqual(donutCells.length, 6);

      const multiPoly = cellsToMultiPolygon(donutCells);
      assert.strictEqual(
        multiPoly.coordinates.length,
        1,
        'Should form 1 connected polygon with hole'
      );

      const polygon = multiPoly.coordinates[0];
      assert.strictEqual(polygon.length, 2, 'Should have 1 exterior ring and 1 hole ring');

      const exterior = polygon[0];
      const hole = polygon[1];

      // 6 hexagons * 3 outer edges = 18 edges -> 19 vertices with closure
      assert.strictEqual(exterior.length, 19, 'Exterior ring should have 18 edges + 1 closure');
      // 6 hexagons * 1 inner edge = 6 edges -> 7 vertices with closure
      assert.strictEqual(hole.length, 7, 'Hole ring should have 6 edges + 1 closure');
    });

    it('dissolves disconnected disjoint clusters into multiple Polygons in MultiPolygon', () => {
      // Cluster 1: San Francisco
      const cellSF = latLngToDualCell(37.7749, -122.4194, 6);
      const clusterSF = [cellSF, getHexNeighbors(cellSF)[0]];

      // Cluster 2: London
      const cellLondon = latLngToDualCell(51.5074, -0.1278, 6);
      const clusterLondon = [cellLondon, getHexNeighbors(cellLondon)[0]];

      const combined = [...clusterSF, ...clusterLondon];
      const multiPoly = cellsToMultiPolygon(combined);

      assert.strictEqual(multiPoly.type, 'MultiPolygon');
      assert.strictEqual(
        multiPoly.coordinates.length,
        2,
        'Should produce exactly 2 separate Polygons for the 2 disjoint clusters'
      );
    });

    it('dissolves multi-resolution primal cells by uncompacting to the finest resolution', () => {
      const parent = latLngToCell(37.7749, -122.4194, 5);
      const children = cellToChildren(parent);

      // Create a set containing child 0, child 1, child 2, plus parent's sibling at res 5
      // Or 1 cell at res 5 and 1 cell at res 6
      const cellRes5 = parent;
      const cellRes6 = children[0];

      // Dissolving these mixed-resolution primal cells must uncompact and succeed
      const multiPoly = cellsToMultiPolygon([cellRes5, cellRes6]);
      assert.strictEqual(multiPoly.type, 'MultiPolygon');
      assert(multiPoly.coordinates.length >= 1, 'Should produce valid MultiPolygon');
    });

    it('generates a standard RFC 7946 Feature<MultiPolygon> via cellsToMultiPolygonFeature', () => {
      const cell = latLngToDualCell(37.7749, -122.4194, 6);
      const feature = cellsToMultiPolygonFeature([cell], { zoneName: 'Downtown Dispatch' });

      assert.strictEqual(feature.type, 'Feature');
      assert.strictEqual(feature.geometry.type, 'MultiPolygon');
      assert.strictEqual(feature.properties.zoneName, 'Downtown Dispatch');
      assert.strictEqual(feature.properties.cellCount, 1);
    });

    it('strictly rejects mixed primal and dual cell IDs', () => {
      const primal = latLngToCell(37.7749, -122.4194, 6);
      const dual = latLngToDualCell(37.7749, -122.4194, 6);

      assert.throws(
        () => cellsToMultiPolygon([primal, dual]),
        /heterogeneous/i,
        'Must reject mixed primal and dual cell types'
      );
    });

    it('exposes all Phase 3 methods directly on the TriHex static class', () => {
      assert.strictEqual(typeof TriHex.cellArea, 'function');
      assert.strictEqual(typeof TriHex.cellPerimeter, 'function');
      assert.strictEqual(typeof TriHex.getResolutionAvgArea, 'function');
      assert.strictEqual(typeof TriHex.getResolutionAvgEdgeLength, 'function');
      assert.strictEqual(typeof TriHex.cellsToMultiPolygon, 'function');
      assert.strictEqual(typeof TriHex.cellsToMultiPolygonFeature, 'function');
      assert.strictEqual(typeof TriHex.sphericalExcess, 'function');
      assert.strictEqual(typeof TriHex.sphericalPolygonArea, 'function');
    });
  });
});

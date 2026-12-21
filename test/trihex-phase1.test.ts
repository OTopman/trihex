import './setup';
import assert from 'assert';
import { TriHex } from '../src/index';

function runPhase1Tests() {
  console.log('🧪 Starting TriHex Phase 1 Core DGGS & Graph Operations Test Suite...\n');

  // ============================================================================
  // 1. Cell Introspection & Euler Singularity Helpers
  // ============================================================================
  console.log('▶ Test 1: Cell Introspection & Euler Singularity Helpers');

  const lagosPrimal = TriHex.latLngToCell(6.5244, 3.3792, 9);
  assert.strictEqual(TriHex.isPrimalCell(lagosPrimal), true, 'Lagos cell must be primal');
  assert.strictEqual(TriHex.isDualCell(lagosPrimal), false, 'Lagos cell must not be dual');
  assert.strictEqual(TriHex.isPentagon(lagosPrimal), false, 'Primal cell cannot be a pentagon');
  assert.strictEqual(TriHex.getCellResolution(lagosPrimal), 9, 'Resolution must be 9');
  assert.strictEqual(typeof TriHex.getCellFace(lagosPrimal), 'number', 'Face must be a number');

  // Dual cell
  const lagosDual = TriHex.latLngToDualCell(6.5244, 3.3792, 9);
  assert.strictEqual(TriHex.isDualCell(lagosDual), true, 'Lagos dual cell must be dual');
  assert.strictEqual(TriHex.isPrimalCell(lagosDual), false, 'Lagos dual cell must not be primal');
  assert.strictEqual(TriHex.getCellResolution(lagosDual), 9, 'Dual resolution must be 9');

  // Test Pentagon count at multiple resolutions (Euler characteristic: exactly 12 across the sphere)
  for (let res = 0; res <= 5; res++) {
    const pentagons = TriHex.getPentagonCells(res);
    assert.strictEqual(pentagons.length, 12, `Must be exactly 12 pentagons at resolution ${res}`);
    for (const p of pentagons) {
      assert.strictEqual(TriHex.isDualCell(p), true, 'Pentagon must be a dual cell');
      assert.strictEqual(
        TriHex.isPentagon(p),
        true,
        'isPentagon must return true for pentagon cell'
      );
      assert.strictEqual(TriHex.getCellResolution(p), res, `Pentagon resolution must match ${res}`);
      const dual = TriHex.getHexDual(p);
      assert.strictEqual(dual.degree, 5, 'Pentagon must have degree 5');
      assert.strictEqual(dual.isPentagon, true, 'Dual metadata must flag isPentagon: true');
      assert.strictEqual(dual.neighbors.length, 5, 'Pentagon must have exactly 5 dual neighbors');
      assert.strictEqual(dual.boundary.length, 5, 'Pentagon must have exactly 5 boundary vertices');
    }
  }
  console.log(
    '  ✓ Verified 12 canonical Euler pentagons across resolutions 0..5 with 100% fidelity'
  );

  // ============================================================================
  // 2. Direct Dual Lookup & Lattice Conversions
  // ============================================================================
  console.log('▶ Test 2: Direct Dual Lookup & Primal <-> Dual Conversions');

  const cities = [
    { name: 'Lagos', lat: 6.5244, lng: 3.3792 },
    { name: 'London', lat: 51.5074, lng: -0.1278 },
    { name: 'Tokyo', lat: 35.6762, lng: 139.6503 },
    { name: 'San Francisco', lat: 37.7749, lng: -122.4194 },
    { name: 'Sydney', lat: -33.8688, lng: 151.2093 },
  ];

  for (const city of cities) {
    const dualCell = TriHex.latLngToDualCell(city.lat, city.lng, 8);
    assert.strictEqual(
      TriHex.isDualCell(dualCell),
      true,
      `${city.name} direct dual must be dual cell`
    );
    assert.strictEqual(TriHex.getCellResolution(dualCell), 8, `${city.name} resolution must be 8`);

    const dualMeta = TriHex.getHexDual(dualCell);
    assert.ok(
      dualMeta.boundary.length === 5 || dualMeta.boundary.length === 6,
      'Boundary has 5 or 6 vertices'
    );

    // Primal to Dual
    const primalCell = TriHex.latLngToCell(city.lat, city.lng, 8);
    const dualsOfPrimal = TriHex.primalToDualCells(primalCell);
    assert.strictEqual(
      dualsOfPrimal.length,
      3,
      'Primal triangle must touch exactly 3 dual vertices'
    );
    assert.notStrictEqual(dualsOfPrimal[0], dualsOfPrimal[1], 'Dual vertices must be distinct');
    assert.notStrictEqual(dualsOfPrimal[1], dualsOfPrimal[2], 'Dual vertices must be distinct');
    assert.notStrictEqual(dualsOfPrimal[0], dualsOfPrimal[2], 'Dual vertices must be distinct');

    // Incidence verification: each of the 3 dual vertices must list primalCell in dualToPrimalCells
    for (const d of dualsOfPrimal) {
      const incidentPrimals = TriHex.dualToPrimalCells(d);
      const degree = TriHex.isPentagon(d) ? 5 : 6;
      assert.strictEqual(
        incidentPrimals.length,
        degree,
        `Dual must have ${degree} incident triangles`
      );
      assert.ok(
        incidentPrimals.includes(primalCell),
        `Dual must contain parent primal triangle ${city.name}`
      );
    }
  }

  // Error handling tests
  assert.throws(() => TriHex.primalToDualCells(lagosDual), /Expected primal triangle cell ID/);
  assert.throws(() => TriHex.dualToPrimalCells(lagosPrimal), /Expected dual Voronoi cell ID/);
  console.log('  ✓ Primal <-> Dual lattice incidence & conversions verified across global cities');

  // ============================================================================
  // 3. Outgoing Directed Edge Helpers
  // ============================================================================
  console.log('▶ Test 3: Outgoing Directed Edge Enumeration');

  // Primal outgoing edges
  const primalEdges = TriHex.originToDirectedEdges(lagosPrimal);
  assert.strictEqual(primalEdges.length, 3, 'Primal cell must have 3 outgoing directed edges');
  for (const e of primalEdges) {
    assert.strictEqual(TriHex.isDirectedEdge(e), true, 'Must be valid directed edge');
    assert.strictEqual(TriHex.getDirectedEdgeOrigin(e), lagosPrimal, 'Origin must match');
    const dest = TriHex.getDirectedEdgeDestination(e);
    const neighbors = TriHex.getCellNeighbors(lagosPrimal);
    assert.ok(neighbors.includes(dest), 'Destination must be an edge neighbor');
    const lengthMeters = TriHex.getDirectedEdgeLength(e);
    assert.ok(lengthMeters > 0, 'Edge length must be positive meters');
  }

  // Dual outgoing edges (regular hexagon)
  const regularDual = lagosDual;
  const dualEdges = TriHex.originToDirectedEdges(regularDual);
  const dualDegree = TriHex.isPentagon(regularDual) ? 5 : 6;
  assert.strictEqual(
    dualEdges.length,
    dualDegree,
    `Dual cell must have ${dualDegree} outgoing directed edges`
  );
  for (const e of dualEdges) {
    assert.strictEqual(TriHex.isDirectedEdge(e), true, 'Must be valid directed edge');
    assert.strictEqual(TriHex.getDirectedEdgeOrigin(e), regularDual, 'Origin must match');
    const dest = TriHex.getDirectedEdgeDestination(e);
    const neighbors = TriHex.getDualNeighbors(regularDual);
    assert.ok(neighbors.includes(dest), 'Destination must be a Voronoi neighbor');
    const lengthMeters = TriHex.getDirectedEdgeLength(e);
    assert.ok(lengthMeters > 0, 'Dual edge length must be positive meters');
  }

  // Dual outgoing edges (pentagon singularity)
  const aPentagon = TriHex.getPentagonCells(4)[0];
  const pentagonEdges = TriHex.originToDirectedEdges(aPentagon);
  assert.strictEqual(
    pentagonEdges.length,
    5,
    'Pentagon must have exactly 5 outgoing directed edges'
  );
  console.log(
    '  ✓ Outgoing directed edges and spherical boundary lengths verified for primal, hex, and pentagons'
  );

  // ============================================================================
  // 4. Concentric Ring Shells (Distances)
  // ============================================================================
  console.log('▶ Test 4: Concentric Ring Shells Partitioning');

  // Hexagonal dual shells
  const hexShells = TriHex.hexRingDistances(lagosDual, 3);
  assert.strictEqual(hexShells.length, 4, 'Radius 3 must return 4 shells (k=0,1,2,3)');
  assert.strictEqual(hexShells[0].length, 1, 'Shell 0 must have 1 cell');
  assert.strictEqual(hexShells[0][0], lagosDual, 'Shell 0 must be origin');
  assert.strictEqual(hexShells[1].length, 6, 'Shell 1 must have 6 cells for regular hexagon');
  assert.strictEqual(hexShells[2].length, 12, 'Shell 2 must have 12 cells for regular hexagon');

  // Verify disjointness and completeness against hexRing
  const flatHexShells = hexShells.flat();
  const fullDisk = TriHex.hexRing(lagosDual, 3);
  assert.strictEqual(
    flatHexShells.length,
    fullDisk.length,
    'Total shell elements must equal hexRing'
  );
  const hexSet = new Set(flatHexShells.map((c) => c.toString()));
  assert.strictEqual(hexSet.size, fullDisk.length, 'All shell elements must be mutually disjoint');

  // Primal triangle shells
  const triShells = TriHex.cellDiskDistances(lagosPrimal, 2);
  assert.strictEqual(triShells.length, 3, 'Radius 2 must return 3 shells (k=0,1,2)');
  assert.strictEqual(triShells[0].length, 1, 'Shell 0 has 1 cell');
  assert.strictEqual(triShells[1].length, 3, 'Shell 1 has 3 cells');
  assert.strictEqual(triShells[2].length, 6, 'Shell 2 has 6 cells');
  const flatTriShells = triShells.flat();
  const fullTriDisk = TriHex.cellDisk(lagosPrimal, 2);
  assert.strictEqual(
    flatTriShells.length,
    fullTriDisk.length,
    'Total triangular shells equal cellDisk (10 cells)'
  );
  console.log(
    '  ✓ Concentric ring shells (hexRingDistances & cellDiskDistances) strictly partition disks'
  );

  // ============================================================================
  // 5. Discrete Grid Distance & Grid Path Traversal
  // ============================================================================
  console.log('▶ Test 5: Discrete Grid Distance & Shortest Grid Path Traversal');

  // 5.1 Identity & Neighbor tests (Primal & Dual)
  assert.strictEqual(TriHex.gridDistance(lagosPrimal, lagosPrimal), 0, 'Self distance is 0');
  assert.deepStrictEqual(
    TriHex.gridPath(lagosPrimal, lagosPrimal),
    [lagosPrimal],
    'Self path is [origin]'
  );

  const primalNeighbors = TriHex.getCellNeighbors(lagosPrimal);
  assert.strictEqual(
    TriHex.gridDistance(lagosPrimal, primalNeighbors[0]),
    1,
    'Immediate neighbor distance is 1'
  );
  assert.deepStrictEqual(
    TriHex.gridPath(lagosPrimal, primalNeighbors[0]),
    [lagosPrimal, primalNeighbors[0]],
    'Immediate neighbor path has 2 cells'
  );

  assert.strictEqual(TriHex.gridDistance(lagosDual, lagosDual), 0, 'Dual self distance is 0');
  const dualNeighbors = TriHex.getDualNeighbors(lagosDual);
  assert.strictEqual(
    TriHex.gridDistance(lagosDual, dualNeighbors[0]),
    1,
    'Dual immediate neighbor distance is 1'
  );
  assert.deepStrictEqual(
    TriHex.gridPath(lagosDual, dualNeighbors[0]),
    [lagosDual, dualNeighbors[0]],
    'Dual immediate neighbor path has 2 cells'
  );

  // 5.2 Multi-hop Distance & Path Verification
  const targetHex = hexShells[3][0]; // cell at distance 3
  const computedDist = TriHex.gridDistance(lagosDual, targetHex);
  assert.strictEqual(computedDist, 3, 'Computed gridDistance must match shell distance 3');

  const computedPath = TriHex.gridPath(lagosDual, targetHex);
  assert.strictEqual(computedPath.length, 4, 'Path for distance 3 must have 4 cells');
  assert.strictEqual(computedPath[0], lagosDual, 'Path starts at origin');
  assert.strictEqual(computedPath[computedPath.length - 1], targetHex, 'Path ends at destination');

  // Verify that every step in path is an actual edge neighbor
  for (let i = 0; i < computedPath.length - 1; i++) {
    const stepNeighbors = TriHex.getDualNeighbors(computedPath[i]);
    assert.ok(
      stepNeighbors.includes(computedPath[i + 1]),
      `Path continuity violation between step ${i} and ${i + 1}`
    );
  }

  // 5.3 Metric space properties: Symmetry & Triangle Inequality
  const hexA = lagosDual;
  const hexB = hexShells[2][0];
  const hexC = hexShells[3][2];

  const dAB = TriHex.gridDistance(hexA, hexB);
  const dBA = TriHex.gridDistance(hexB, hexA);
  assert.strictEqual(dAB, dBA, 'gridDistance must be strictly symmetric: d(A,B) == d(B,A)');

  const dBC = TriHex.gridDistance(hexB, hexC);
  const dAC = TriHex.gridDistance(hexA, hexC);
  assert.ok(
    dAC <= dAB + dBC,
    `Triangle inequality must hold: d(A,C) [${dAC}] <= d(A,B) [${dAB}] + d(B,C) [${dBC}]`
  );

  // 5.4 Seam Crossing Grid Path Test (Icosahedron seam)
  // Pick two primal cells on opposite sides of an icosahedron edge
  const cellNearSeam1 = TriHex.latLngToCell(0.1, 0.1, 5);
  const cellNearSeam2 = TriHex.latLngToCell(-0.1, -0.1, 5);
  const seamDist = TriHex.gridDistance(cellNearSeam1, cellNearSeam2);
  const seamPath = TriHex.gridPath(cellNearSeam1, cellNearSeam2);
  assert.strictEqual(seamPath.length, seamDist + 1, 'Seam path length must equal seamDist + 1');
  for (let i = 0; i < seamPath.length - 1; i++) {
    const stepNeighbors = TriHex.getCellNeighbors(seamPath[i]);
    assert.ok(
      stepNeighbors.includes(seamPath[i + 1]),
      `Seam crossing continuity violation at step ${i}`
    );
  }
  console.log(
    '  ✓ Grid distance and shortest grid paths verified with metric invariants and seam crossings'
  );

  // 5.5 Error Handling
  assert.throws(
    () => TriHex.gridDistance(lagosPrimal, lagosDual),
    /heterogeneous cell types/,
    'Must reject heterogeneous cells'
  );

  const coarserPrimal = TriHex.cellToParent(lagosPrimal, 8);
  assert.throws(
    () => TriHex.gridDistance(lagosPrimal, coarserPrimal),
    /Resolution mismatch/,
    'Must reject resolution mismatch'
  );

  assert.throws(
    () => TriHex.gridDistance(lagosDual, targetHex, { maxHops: 1 }),
    /exceeds maximum permitted search budget/,
    'Must respect maxHops budget'
  );

  console.log('  ✓ Strict validation of cell types, resolutions, and search budgets confirmed\n');

  console.log('🏆 ALL PHASE 1 CORE DGGS & GRAPH TESTS PASSED WITH ZERO DEFECTS!\n');
}

describe('TriHex Phase 1 Suite', () => {
  it('passes all phase 1 tests', () => {
    runPhase1Tests();
  });
});

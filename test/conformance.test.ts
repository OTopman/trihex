/**
 * Verifies the JavaScript reference implementation against the committed golden
 * conformance vectors (conformance/vectors/*.jsonl). See conformance/README.md.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  cellArea,
  cellPerimeter,
  cellToBoundary,
  cellToChildrenRange,
  cellToLatLng,
  cellToParent,
  getCellNeighbors,
  getHexDual,
  gridDistance,
  latLngToCell,
} from '../src/index';
import {
  CellAreaVector,
  CellGeometryVector,
  fromHex,
  GridDistanceVector,
  hex,
  HexDualVector,
  HierarchyVector,
  LatLngPair,
  LatLngToCellVector,
  Manifest,
  MANIFEST_PATH,
  NeighborsVector,
  readVectors,
  sha256,
  TOLERANCE,
  VECTOR_FILES,
  VECTORS_DIR,
} from '../conformance/format';

function assertCoordClose(actual: LatLngPair, expected: LatLngPair, context: string): void {
  const dLat = Math.abs(actual[0] - expected[0]);
  // Longitudes of ±180 are the same meridian
  let dLng = Math.abs(actual[1] - expected[1]);
  if (dLng > 180) dLng = 360 - dLng;
  // Longitude is meaningless at the poles
  if (Math.abs(expected[0]) > 90 - 1e-9) dLng = 0;
  assert(
    dLat <= TOLERANCE.coordinateDegrees && dLng <= TOLERANCE.coordinateDegrees,
    `${context}: expected [${expected}] got [${actual}] (Δlat=${dLat}, Δlng=${dLng})`
  );
}

function assertRelClose(actual: number, expected: number, context: string): void {
  const rel = Math.abs(actual - expected) / Math.max(Math.abs(expected), Number.MIN_VALUE);
  assert(rel <= TOLERANCE.relativeMetric, `${context}: expected ${expected} got ${actual}`);
}

describe('Golden conformance vectors', () => {
  it('manifest checksums and line counts match the committed vector files', () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
    for (const file of VECTOR_FILES) {
      const content = fs.readFileSync(path.join(VECTORS_DIR, file));
      const entry = manifest.files[file];
      assert(entry, `manifest.json is missing ${file}`);
      assert.strictEqual(sha256(content), entry.sha256, `${file} was modified by hand`);
      const lines = content.toString('utf8').split('\n').filter(Boolean).length;
      assert.strictEqual(lines, entry.lines, `${file} line count mismatch`);
    }
  });

  it('latLngToCell matches exactly', () => {
    for (const v of readVectors<LatLngToCellVector>('latlng_to_cell.jsonl')) {
      const actual = hex(latLngToCell(v.lat, v.lng, v.res));
      assert.strictEqual(
        actual,
        v.cell,
        `latLngToCell(${v.lat}, ${v.lng}, ${v.res})${v.tag ? ` [${v.tag}]` : ''}`
      );
    }
  });

  it('cell centers and boundaries match within tolerance', () => {
    for (const v of readVectors<CellGeometryVector>('cell_geometry.jsonl')) {
      const id = fromHex(v.cell);
      const center = cellToLatLng(id);
      assertCoordClose([center.lat, center.lng], v.center, `center(${v.cell})`);
      const boundary = cellToBoundary(id);
      assert.strictEqual(boundary.length, v.boundary.length, `boundary length (${v.cell})`);
      boundary.forEach((c, i) =>
        assertCoordClose([c.lat, c.lng], v.boundary[i], `boundary[${i}](${v.cell})`)
      );
    }
  });

  it('hierarchy (parents and children ranges) matches exactly', () => {
    for (const v of readVectors<HierarchyVector>('hierarchy.jsonl')) {
      const id = fromHex(v.cell);
      for (const [res, parent] of Object.entries(v.parents)) {
        assert.strictEqual(hex(cellToParent(id, Number(res))), parent, `parent(${v.cell}, ${res})`);
      }
      if (v.childrenRange) {
        const range = cellToChildrenRange(id, v.childrenRange.res);
        assert.strictEqual(hex(range.start), v.childrenRange.start, `childrenStart(${v.cell})`);
        assert.strictEqual(hex(range.end), v.childrenRange.end, `childrenEnd(${v.cell})`);
      }
    }
  });

  it('primal neighbors match exactly (including order)', () => {
    for (const v of readVectors<NeighborsVector>('neighbors.jsonl')) {
      assert.deepStrictEqual(getCellNeighbors(fromHex(v.cell)).map(hex), v.neighbors, v.cell);
    }
  });

  it('hexagonal Voronoi duals match', () => {
    for (const v of readVectors<HexDualVector>('hex_dual.jsonl')) {
      const dual = getHexDual(fromHex(v.cell));
      assert.strictEqual(hex(dual.id), v.canonical, `canonical(${v.cell})`);
      assert.strictEqual(dual.isPentagon, v.isPentagon, `isPentagon(${v.cell})`);
      assert.deepStrictEqual(dual.neighbors.map(hex), v.neighbors, `neighbors(${v.cell})`);
      assertCoordClose([dual.center.lat, dual.center.lng], v.center, `dualCenter(${v.cell})`);
      assert.strictEqual(dual.boundary.length, v.boundary.length, `dualBoundary(${v.cell})`);
      dual.boundary.forEach((c, i) =>
        assertCoordClose([c.lat, c.lng], v.boundary[i], `dualBoundary[${i}](${v.cell})`)
      );
    }
  });

  it('grid distances match exactly', () => {
    for (const v of readVectors<GridDistanceVector>('grid_distance.jsonl')) {
      assert.strictEqual(
        gridDistance(fromHex(v.a), fromHex(v.b)),
        v.distance,
        `gridDistance(${v.a}, ${v.b})`
      );
    }
  });

  it('cell areas and perimeters match within relative tolerance', () => {
    for (const v of readVectors<CellAreaVector>('cell_area.jsonl')) {
      const id = fromHex(v.cell);
      assertRelClose(cellArea(id, 'rads2'), v.rads2, `area rads2(${v.cell})`);
      assertRelClose(cellArea(id, 'm2'), v.m2, `area m2(${v.cell})`);
      assertRelClose(cellPerimeter(id, 'm'), v.perimeterM, `perimeter(${v.cell})`);
    }
  });
});

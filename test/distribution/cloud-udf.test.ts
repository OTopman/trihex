/**
 * Verifies the BigQuery / Snowflake JavaScript UDF bundle (sql/cloud/trihex.udf.js)
 * inside a bare node:vm context with no Node.js globals (matching V8 isolates).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  CellAreaVector,
  LatLngToCellVector,
  NeighborsVector,
  readVectors,
  TOLERANCE,
} from '../../conformance/format';

const ROOT = path.resolve(__dirname, '..', '..');
const UDF_PATH = path.join(ROOT, 'sql', 'cloud', 'trihex.udf.js');

function loadUdfInSandbox(): Record<string, (...args: unknown[]) => unknown> {
  assert(
    fs.existsSync(UDF_PATH),
    'sql/cloud/trihex.udf.js is missing — run `node scripts/build.cjs` first'
  );
  const code = fs.readFileSync(UDF_PATH, 'utf8');
  const context = vm.createContext({});
  vm.runInContext(code, context, { filename: 'trihex.udf.js' });
  const lib = (context as { TriHexLib?: Record<string, (...args: unknown[]) => unknown> })
    .TriHexLib;
  assert(lib, 'TriHexLib global was not exposed by trihex.udf.js');
  return lib;
}

describe('Cloud JS UDF bundle (BigQuery / Snowflake)', () => {
  it('loads in a bare V8 VM context and matches golden conformance samples', () => {
    const lib = loadUdfInSandbox();

    const latLngSample = readVectors<LatLngToCellVector>('latlng_to_cell.jsonl').filter(
      (_, i) => i % 100 === 0
    );
    for (const v of latLngSample) {
      assert.strictEqual(lib.latLngToCellHex(v.lat, v.lng, v.res), v.cell);
      assert.strictEqual(lib.dispatch('lat_lng_to_cell_hex', [v.lat, v.lng, v.res]), v.cell);
    }

    const neighborSample = readVectors<NeighborsVector>('neighbors.jsonl').slice(0, 50);
    for (const v of neighborSample) {
      assert.deepStrictEqual(Array.from(lib.cellNeighborsHex(v.cell) as string[]), v.neighbors);
    }

    const areaSample = readVectors<CellAreaVector>('cell_area.jsonl').slice(0, 50);
    for (const v of areaSample) {
      const actual = lib.cellAreaValue(v.cell, 'm2') as number;
      const rel = Math.abs(actual - v.m2) / v.m2;
      assert(rel <= TOLERANCE.relativeMetric, `area mismatch for ${v.cell}: ${actual} vs ${v.m2}`);
    }

    // GeoJSON string output parses to valid RFC 7946 Polygon
    const geom = JSON.parse(lib.cellToGeoJSONString(latLngSample[0].cell) as string);
    assert.strictEqual(geom.type, 'Polygon');
    assert.strictEqual(geom.coordinates[0].length, 4);

    // Dual, parent, range, disk and validation helpers
    const dualHex = lib.latLngToDualCellHex(6.5244, 3.3792, 6) as string;
    assert.strictEqual(lib.isValidCellHex(dualHex), true);
    assert.strictEqual(lib.isValidCellHex('not-a-cell'), false);
    const parent = lib.cellToParentHex(latLngSample[0].cell, 0) as string;
    assert.strictEqual(typeof parent, 'string');
    const range = lib.cellToChildrenRangeHex(parent, 2) as { start: string; end: string };
    assert.strictEqual(BigInt(`0x${range.end}`) - BigInt(`0x${range.start}`) + 1n, 16n);
    assert.strictEqual((lib.cellDiskHex(parent, 1) as string[]).length, 4);

    assert.throws(() => lib.dispatch('nonexistent_op', []), /Unknown TriHex UDF operation/);
  });
});

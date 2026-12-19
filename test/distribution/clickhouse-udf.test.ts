/**
 * Verifies the ClickHouse executable UDF (sql/clickhouse/trihex-udf.mjs)
 * over stdin/stdout TabSeparated protocol against golden conformance vectors.
 */
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
  CellAreaVector,
  fromHex,
  LatLngToCellVector,
  NeighborsVector,
  readVectors,
  TOLERANCE,
} from '../../conformance/format';

const SCRIPT = path.resolve(__dirname, '..', '..', 'sql', 'clickhouse', 'trihex-udf.mjs');

function runUdf(op: string, lines: string[]): string[] {
  const stdout = execFileSync(process.execPath, [SCRIPT, op], {
    input: lines.join('\n') + '\n',
    encoding: 'utf8',
  });
  return stdout.trimEnd().split('\n');
}

describe('ClickHouse executable UDF (trihex-udf.mjs)', () => {
  it('encodes lat_lng_to_cell accurately over TSV protocol', () => {
    const sample = readVectors<LatLngToCellVector>('latlng_to_cell.jsonl').filter(
      (_, i) => i % 250 === 0
    );
    const output = runUdf(
      'lat_lng_to_cell',
      sample.map((v) => `${v.lat}\t${v.lng}\t${v.res}`)
    );
    assert.strictEqual(output.length, sample.length);
    sample.forEach((v, i) => {
      assert.strictEqual(BigInt(output[i]), fromHex(v.cell));
    });
  });

  it('returns ClickHouse Array(Int64) literals for cell_neighbors and areas', () => {
    const nbSample = readVectors<NeighborsVector>('neighbors.jsonl').slice(0, 20);
    const nbOut = runUdf(
      'cell_neighbors',
      nbSample.map((v) => fromHex(v.cell).toString())
    );
    nbSample.forEach((v, i) => {
      const expected = `[${v.neighbors.map((h) => fromHex(h).toString()).join(',')}]`;
      assert.strictEqual(nbOut[i], expected);
    });

    const areaSample = readVectors<CellAreaVector>('cell_area.jsonl').slice(0, 20);
    const areaOut = runUdf(
      'cell_area',
      areaSample.map((v) => `${fromHex(v.cell)}\tm2`)
    );
    areaSample.forEach((v, i) => {
      const actual = Number(areaOut[i]);
      const rel = Math.abs(actual - v.m2) / v.m2;
      assert(rel <= TOLERANCE.relativeMetric);
    });
  });
});

import { Int32, makeData, makeVector, Schema, Struct, Table } from 'apache-arrow';
import assert from 'node:assert';
import { latLngToCell, latLngToDualCell } from 'trihex';
import {
  arrowVectorToBigInt64Array,
  arrowVectorToCells,
  cellsToArrowVector,
  createTriHexField,
  deserializeArrowTable,
  isTriHexField,
  serializeArrowTable,
  TRIHEX_EXTENSION_NAME,
  validateTriHexVector,
  withTriHexSchemaMetadata,
} from '../src/index';

describe('@trihex/arrow', () => {
  it('annotates Arrow fields with trihex.cell extension metadata', () => {
    const field = createTriHexField('cell_id', { resolution: 9, mode: 'triangle' });
    assert.strictEqual(field.name, 'cell_id');
    assert.strictEqual(field.nullable, false);
    assert.strictEqual(isTriHexField(field), true);
    assert.strictEqual(field.metadata.get('ARROW:extension:name'), TRIHEX_EXTENSION_NAME);
    const meta = JSON.parse(field.metadata.get('ARROW:extension:metadata')!);
    assert.deepStrictEqual(meta, {
      layout: 'trihex-63',
      version: 1,
      resolution: 9,
      mode: 'triangle',
    });
  });

  it('wraps BigInt64Array zero-copy and round-trips through Arrow IPC', () => {
    const cells = [
      latLngToCell(6.5244, 3.3792, 9),
      latLngToCell(51.5074, -0.1278, 9),
      latLngToDualCell(37.7749, -122.4194, 6),
    ];
    const raw = new BigInt64Array(cells);
    const vec = cellsToArrowVector(raw);

    // Zero-copy check: backing ArrayBuffer is the exact same object.
    const view = arrowVectorToBigInt64Array(vec);
    assert.strictEqual(view.buffer, raw.buffer);
    assert.deepStrictEqual(Array.from(view), cells);
    assert.deepStrictEqual(arrowVectorToCells(vec), cells);

    const field = createTriHexField('trihex', { resolution: 9 });
    const schema = withTriHexSchemaMetadata(new Schema([field]), {
      columnName: 'trihex',
      resolution: 9,
    });
    const structData = makeData({
      type: new Struct(schema.fields),
      length: vec.length,
      nullCount: 0,
      children: [vec.data[0]],
    });
    const table = new Table(schema, structData);
    const roundTrip = deserializeArrowTable(serializeArrowTable(table, 'file'));

    assert.strictEqual(roundTrip.numRows, cells.length);
    const rtField = roundTrip.schema.fields[0];
    assert.strictEqual(isTriHexField(rtField), true);
    const dggsMeta = JSON.parse(roundTrip.schema.metadata.get('dggs')!);
    assert.strictEqual(dggsMeta.name, 'trihex');
    assert.strictEqual(dggsMeta.resolution, 9);

    const rtCol = roundTrip.getChild('trihex')!;
    assert.deepStrictEqual(arrowVectorToCells(rtCol), cells);
  });

  it('handles sliced vectors and rejects invalid IDs and wrong Arrow types', () => {
    const cells = [
      latLngToCell(0, 0, 5),
      latLngToCell(10, 20, 5),
      latLngToCell(-30, 40, 5),
      latLngToCell(50, -60, 5),
    ];
    const vec = cellsToArrowVector(cells);
    const sliced = vec.slice(1, 3);
    assert.deepStrictEqual(arrowVectorToCells(sliced), [cells[1], cells[2]]);
    assert.deepStrictEqual(Array.from(arrowVectorToBigInt64Array(sliced)), [cells[1], cells[2]]);

    // Reject negative ID on construction
    assert.throws(() => cellsToArrowVector(new BigInt64Array([-1n])));

    // Reject non-Int64 vector
    const int32Vec = makeVector(
      makeData({ type: new Int32(), length: 2, nullCount: 0, data: new Int32Array([1, 2]) })
    );
    assert.throws(
      () => validateTriHexVector(int32Vec as unknown as ReturnType<typeof cellsToArrowVector>),
      TypeError
    );
  });
});

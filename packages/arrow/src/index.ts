/**
 * @trihex/arrow — Apache Arrow & GeoParquet adapter for TriHex 63-bit cell IDs.
 *
 * Defines the canonical Arrow extension type `trihex.cell`:
 *   - storage type: Int64 (strictly non-negative 63-bit integers)
 *   - ARROW:extension:name: "trihex.cell"
 *   - ARROW:extension:metadata: {"layout":"trihex-63","version":1}
 */
import {
  DataType,
  Field,
  Int64,
  makeData,
  makeVector,
  Schema,
  Table,
  tableFromIPC,
  tableToIPC,
  Vector,
} from 'apache-arrow';
import { bigInt64ArrayToCells, cellsToBigInt64Array, TriHexId, validateCellId } from 'trihex';

export const TRIHEX_EXTENSION_NAME = 'trihex.cell';
export const TRIHEX_LAYOUT = 'trihex-63';
export const TRIHEX_EXTENSION_VERSION = 1;

export interface TriHexFieldOptions {
  nullable?: boolean;
  resolution?: number;
  mode?: 'triangle' | 'hexDual';
}

export interface TriHexSchemaMetadataOptions {
  columnName?: string;
  resolution?: number;
  mode?: 'triangle' | 'hexDual';
}

export interface TriHexExtensionMetadata {
  layout: typeof TRIHEX_LAYOUT;
  version: typeof TRIHEX_EXTENSION_VERSION;
  resolution?: number;
  mode?: 'triangle' | 'hexDual';
}

function assertInt64Vector(vector: Vector): asserts vector is Vector<Int64> {
  if (!DataType.isInt(vector.type) || vector.type.bitWidth !== 64 || !vector.type.isSigned) {
    throw new TypeError(`Expected signed Int64 Arrow vector, received ${vector.type.toString()}`);
  }
}

/**
 * Creates an Arrow `Field<Int64>` annotated with the `trihex.cell` extension metadata.
 */
export function createTriHexField(name = 'trihex', options: TriHexFieldOptions = {}): Field<Int64> {
  const extMeta: TriHexExtensionMetadata = {
    layout: TRIHEX_LAYOUT,
    version: TRIHEX_EXTENSION_VERSION,
  };
  if (options.resolution !== undefined) {
    extMeta.resolution = options.resolution;
  }
  if (options.mode !== undefined) {
    extMeta.mode = options.mode;
  }

  const metadata = new Map<string, string>([
    ['ARROW:extension:name', TRIHEX_EXTENSION_NAME],
    ['ARROW:extension:metadata', JSON.stringify(extMeta)],
  ]);

  return new Field<Int64>(name, new Int64(), options.nullable ?? false, metadata);
}

/**
 * Returns true if the given Arrow `Field` is annotated as a `trihex.cell` extension type.
 */
export function isTriHexField(field: Field): boolean {
  return field.metadata.get('ARROW:extension:name') === TRIHEX_EXTENSION_NAME;
}

/**
 * Wraps TriHex cell IDs as an Arrow `Vector<Int64>`.
 *
 * When given a `BigInt64Array`, the underlying memory buffer is wrapped **zero-copy**.
 * When given a `TriHexId[]`, `cellsToBigInt64Array` validates and packs the values first.
 */
export function cellsToArrowVector(cells: TriHexId[] | BigInt64Array): Vector<Int64> {
  let values: BigInt64Array;
  if (cells instanceof BigInt64Array) {
    for (let i = 0; i < cells.length; i++) {
      validateCellId(cells[i]);
    }
    values = cells;
  } else {
    values = cellsToBigInt64Array(cells);
  }

  const data = makeData({
    type: new Int64(),
    length: values.length,
    nullCount: 0,
    data: values,
  });
  return makeVector(data);
}

/**
 * Extracts validated TriHexIds from a signed Int64 Arrow vector.
 * Handles multi-chunk vectors, slices, and null entries cleanly (nulls become `null`).
 */
export function arrowVectorToCells(
  vector: Vector<Int64>,
  options: { validate?: boolean } = {}
): (TriHexId | null)[] {
  assertInt64Vector(vector);
  const validate = options.validate ?? true;
  const out: (TriHexId | null)[] = new Array(vector.length);

  for (let i = 0; i < vector.length; i++) {
    const val = vector.get(i);
    if (val === null || val === undefined) {
      out[i] = null;
    } else {
      const id = typeof val === 'bigint' ? val : BigInt(val);
      if (validate) {
        validateCellId(id);
      }
      out[i] = id;
    }
  }
  return out;
}

/**
 * Returns a **zero-copy** `BigInt64Array` view over a single-chunk, null-free Int64 vector.
 * Throws if the vector contains nulls or spans multiple record-batch chunks.
 */
export function arrowVectorToBigInt64Array(vector: Vector<Int64>): BigInt64Array {
  assertInt64Vector(vector);
  if (vector.nullCount > 0) {
    throw new RangeError(
      `arrowVectorToBigInt64Array requires a null-free vector (found ${vector.nullCount} nulls)`
    );
  }
  if (vector.data.length !== 1) {
    throw new RangeError(
      `arrowVectorToBigInt64Array requires a contiguous single-chunk vector (found ${vector.data.length} chunks)`
    );
  }
  const chunk = vector.data[0];
  const raw = chunk.values as unknown as ArrayBufferView;
  let view: BigInt64Array;
  if (raw instanceof BigInt64Array) {
    // apache-arrow's `chunk.values` getter may already be shifted to `chunk.offset`.
    const start = raw.length === chunk.length ? 0 : chunk.offset;
    view = raw.subarray(start, start + chunk.length);
  } else {
    // Fallback if a backing buffer is exposed as Int32Array (2 int32 per int64).
    const elemCount = raw.byteLength / 8;
    const start = elemCount === chunk.length ? 0 : chunk.offset;
    const byteOffset = raw.byteOffset + start * 8;
    view = new BigInt64Array(raw.buffer, byteOffset, chunk.length);
  }
  for (let i = 0; i < view.length; i++) {
    validateCellId(view[i]);
  }
  return view;
}

/**
 * Validates every non-null element in a signed Int64 Arrow vector.
 */
export function validateTriHexVector(vector: Vector<Int64>): void {
  assertInt64Vector(vector);
  for (let i = 0; i < vector.length; i++) {
    const val = vector.get(i);
    if (val !== null && val !== undefined) {
      validateCellId(typeof val === 'bigint' ? val : BigInt(val));
    }
  }
}

/**
 * Returns a new Arrow `Schema` with the GeoParquet/Arrow `dggs` metadata entry attached.
 */
export function withTriHexSchemaMetadata(
  schema: Schema,
  options: TriHexSchemaMetadataOptions = {}
): Schema {
  const metadata = new Map(schema.metadata);
  const dggs: Record<string, unknown> = {
    name: 'trihex',
    version: TRIHEX_EXTENSION_VERSION,
    layout: TRIHEX_LAYOUT,
    column: options.columnName ?? 'trihex',
  };
  if (options.resolution !== undefined) dggs.resolution = options.resolution;
  if (options.mode !== undefined) dggs.mode = options.mode;

  metadata.set('dggs', JSON.stringify(dggs));
  return new Schema(schema.fields, metadata);
}

/**
 * Serializes an Arrow `Table` to Arrow IPC bytes (`stream` or `file` format).
 */
export function serializeArrowTable(table: Table, format: 'stream' | 'file' = 'file'): Uint8Array {
  return tableToIPC(table, format);
}

/**
 * Deserializes an Arrow `Table` from Arrow IPC bytes.
 */
export function deserializeArrowTable(bytes: Uint8Array): Table {
  return tableFromIPC(bytes);
}

export { bigInt64ArrayToCells, cellsToBigInt64Array };

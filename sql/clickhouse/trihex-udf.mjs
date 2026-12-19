#!/usr/bin/env node
/**
 * Zero-dependency ClickHouse executable UDF for TriHex (TabSeparated protocol).
 *
 * Usage (see sql/clickhouse/trihex_functions.xml):
 *   node trihex-udf.mjs <op>
 *
 * Operations (stdin TSV -> stdout TSV):
 *   lat_lng_to_cell     lat\tlng\tres        -> decimal Int64 cell ID
 *   lat_lng_to_dual     lat\tlng\tres        -> decimal Int64 dual cell ID
 *   cell_to_lat         id                   -> latitude (float)
 *   cell_to_lng         id                   -> longitude (float)
 *   cell_neighbors      id                   -> ClickHouse Array(Int64) literal [a,b,c]
 *   cell_area           id\tunit             -> area float (m2|km2|rads2)
 */
import readline from 'node:readline';
import {
  cellArea,
  cellToLatLng,
  getCellNeighbors,
  latLngToCell,
  latLngToDualCell,
} from '../../dist/esm/index.js';

const op = process.argv[2];

const handlers = {
  lat_lng_to_cell(cols) {
    return latLngToCell(Number(cols[0]), Number(cols[1]), Number(cols[2])).toString();
  },
  lat_lng_to_dual(cols) {
    return latLngToDualCell(Number(cols[0]), Number(cols[1]), Number(cols[2])).toString();
  },
  cell_to_lat(cols) {
    return String(cellToLatLng(BigInt(cols[0])).lat);
  },
  cell_to_lng(cols) {
    return String(cellToLatLng(BigInt(cols[0])).lng);
  },
  cell_neighbors(cols) {
    const nbs = getCellNeighbors(BigInt(cols[0]));
    return `[${nbs.map((id) => id.toString()).join(',')}]`;
  },
  cell_area(cols) {
    return String(cellArea(BigInt(cols[0]), cols[1] || 'm2'));
  },
};

const fn = handlers[op];
if (!fn) {
  process.stderr.write(
    `Unknown operation "${op}". Expected one of: ${Object.keys(handlers).join(', ')}\n`
  );
  process.exit(2);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line) return;
  const cols = line.split('\t');
  process.stdout.write(`${fn(cols)}\n`);
});

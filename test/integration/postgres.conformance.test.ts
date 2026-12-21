/**
 * PostgreSQL conformance tests for sql/postgres/trihex.sql (+ trihex_postgis.sql).
 *
 * Requires a running PostgreSQL 16 + PostGIS instance:
 *   docker compose -f docker-compose.postgres.yml up -d --wait
 *   npm run test:integration:postgres
 *
 * Connection: TRIHEX_PG_URL (default postgres://postgres:trihex@localhost:54329/trihex)
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import {
  CellAreaVector,
  CellGeometryVector,
  fromHex,
  hex,
  HexDualVector,
  HierarchyVector,
  LatLngPair,
  LatLngToCellVector,
  NeighborsVector,
  readVectors,
  TOLERANCE,
} from '../../conformance/format';
import { cellDisk, isValidCell, latLngToCell } from '../../src/index';

const PG_URL = process.env.TRIHEX_PG_URL ?? 'postgres://postgres:trihex@localhost:54329/trihex';
const SQL_DIR = path.resolve(__dirname, '..', '..', 'sql', 'postgres');
const CHUNK = 4000;

const client = new Client({ connectionString: PG_URL });

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function isDualHex(cell: string): boolean {
  return ((fromHex(cell) >> 53n) & 1n) === 1n;
}

function assertCoordClose(actual: LatLngPair, expected: LatLngPair, context: string): void {
  const dLat = Math.abs(actual[0] - expected[0]);
  let dLng = Math.abs(actual[1] - expected[1]);
  if (dLng > 180) dLng = 360 - dLng;
  if (Math.abs(expected[0]) > 90 - 1e-9) dLng = 0;
  assert(
    dLat <= TOLERANCE.coordinateDegrees && dLng <= TOLERANCE.coordinateDegrees,
    `${context}: expected [${expected}] got [${actual}] (Δlat=${dLat}, Δlng=${dLng})`
  );
}

function relErr(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.max(Math.abs(expected), Number.MIN_VALUE);
}

/** Runs `fn(id)` for each id in SQL and returns results in input order. */
async function mapIds<T = string>(ids: string[], expr: string): Promise<T[]> {
  const results: T[] = [];
  for (const part of chunks(ids)) {
    const { rows } = await client.query(
      `SELECT ${expr} AS r FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id, ord) ORDER BY ord`,
      [part]
    );
    for (const row of rows) results.push(row.r as T);
  }
  return results;
}

async function expectSqlError(sql: string, params: unknown[] = []): Promise<void> {
  await assert.rejects(client.query(sql, params), (err: Error & { code?: string }) => {
    assert(
      ['22023', '22P02'].includes(err.code ?? ''),
      `unexpected SQLSTATE ${err.code}: ${err.message}`
    );
    return true;
  });
}

beforeAll(async () => {
  await client.connect();
  await client.query('CREATE EXTENSION IF NOT EXISTS postgis');
  await client.query(fs.readFileSync(path.join(SQL_DIR, 'trihex.sql'), 'utf8'));
  await client.query(fs.readFileSync(path.join(SQL_DIR, 'trihex_postgis.sql'), 'utf8'));
});

afterAll(async () => {
  await client.end();
});

describe('PostgreSQL Layer A (pure SQL bit operations)', () => {
  it('trihex_is_valid matches isValidCell for vector cells and malformed IDs', async () => {
    const valid = [
      ...readVectors<LatLngToCellVector>('latlng_to_cell.jsonl')
        .slice(0, 2000)
        .map((v) => v.cell),
      ...readVectors<HexDualVector>('hex_dual.jsonl')
        .slice(0, 500)
        .flatMap((v) => [v.canonical, ...v.neighbors]),
    ].map((h) => fromHex(h));

    const primal = fromHex(readVectors<LatLngToCellVector>('latlng_to_cell.jsonl')[100].cell);
    const dual = fromHex(readVectors<HexDualVector>('hex_dual.jsonl')[50].canonical);
    const malformed = [
      -1n,
      (20n << 58n) | (3n << 54n), // face 20
      (21n << 58n) | (1n << 54n), // face 21
      (0n << 58n) | (2n << 54n) | (1n << 20n), // primal padding bit above 2*res
      dual | (1n << 45n), // dual reserved high bit
      dual | 1n, // dual reserved low bit
      (3n << 58n) | (1n << 54n) | (1n << 53n) | (2n << 26n) | (1n << 10n), // dual I+J > N at res 1
      primal,
      dual,
    ];

    const ids = [...valid, ...malformed];
    const sqlValid = await mapIds<boolean>(ids.map(String), 'trihex_is_valid(id)');
    ids.forEach((id, i) => {
      assert.strictEqual(sqlValid[i], isValidCell(id), `trihex_is_valid(0x${id.toString(16)})`);
    });
  });

  it('accessors, hex strings and errors match the TypeScript reference', async () => {
    const cells = readVectors<LatLngToCellVector>('latlng_to_cell.jsonl').slice(0, 3000);
    const ids = cells.map((v) => fromHex(v.cell).toString());
    const { rows } = await client.query(
      `SELECT trihex_get_face(id) AS face, trihex_get_resolution(id) AS res,
              trihex_is_dual(id) AS dual, trihex_to_string(id) AS str,
              trihex_from_string(trihex_to_string(id))::text AS back,
              trihex_from_string('0x' || upper(trihex_to_string(id)))::text AS back_prefixed
       FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id, ord) ORDER BY ord`,
      [ids]
    );
    rows.forEach((row, i) => {
      const id = fromHex(cells[i].cell);
      assert.strictEqual(row.face, Number((id >> 58n) & 31n));
      assert.strictEqual(row.res, cells[i].res);
      assert.strictEqual(row.dual, false);
      assert.strictEqual(row.str, cells[i].cell);
      assert.strictEqual(row.back, id.toString());
      assert.strictEqual(row.back_prefixed, id.toString());
    });

    await expectSqlError(`SELECT trihex_from_string('xyz')`);
    await expectSqlError(`SELECT trihex_from_string('ffffffffffffffff')`);
    await expectSqlError(`SELECT trihex_to_string(-1)`);
  });

  it('parents and dense children ranges match hierarchy vectors exactly', async () => {
    const records = readVectors<HierarchyVector>('hierarchy.jsonl');
    const pairCells: string[] = [];
    const pairRes: number[] = [];
    const expected: string[] = [];
    for (const v of records) {
      for (const [res, parent] of Object.entries(v.parents)) {
        pairCells.push(fromHex(v.cell).toString());
        pairRes.push(Number(res));
        expected.push(parent);
      }
    }
    for (let offset = 0; offset < pairCells.length; offset += CHUNK) {
      const { rows } = await client.query(
        `SELECT trihex_cell_to_parent(id, r)::text AS p
         FROM unnest($1::bigint[], $2::int[]) WITH ORDINALITY AS t(id, r, ord) ORDER BY ord`,
        [pairCells.slice(offset, offset + CHUNK), pairRes.slice(offset, offset + CHUNK)]
      );
      rows.forEach((row, i) => {
        assert.strictEqual(hex(BigInt(row.p)), expected[offset + i], `parent #${offset + i}`);
      });
    }

    const withRange = records.filter((v) => v.childrenRange);
    const { rows } = await client.query(
      `SELECT trihex_children_start(id, r)::text AS s, trihex_children_end(id, r)::text AS e,
              lower(trihex_children_range(id, r))::text AS lo,
              (upper(trihex_children_range(id, r)) - 1)::text AS hi
       FROM unnest($1::bigint[], $2::int[]) WITH ORDINALITY AS t(id, r, ord) ORDER BY ord`,
      [withRange.map((v) => fromHex(v.cell).toString()), withRange.map((v) => v.childrenRange!.res)]
    );
    rows.forEach((row, i) => {
      const range = withRange[i].childrenRange!;
      assert.strictEqual(hex(BigInt(row.s)), range.start);
      assert.strictEqual(hex(BigInt(row.e)), range.end);
      assert.strictEqual(row.lo, row.s);
      assert.strictEqual(row.hi, row.e);
    });

    // Default target_res = res - 1
    const sample = fromHex(records[10].cell);
    const { rows: defRows } = await client.query(
      'SELECT trihex_cell_to_parent($1::bigint)::text AS p',
      [sample.toString()]
    );
    const res = Number((sample >> 54n) & 15n);
    assert.strictEqual(hex(BigInt(defRows[0].p)), records[10].parents[String(res - 1)]);

    // Errors: dual input, finer target, res-0 parent
    const dual = fromHex(readVectors<HexDualVector>('hex_dual.jsonl')[60].canonical).toString();
    await expectSqlError('SELECT trihex_cell_to_parent($1::bigint, 0)', [dual]);
    await expectSqlError('SELECT trihex_cell_to_parent($1::bigint, 15)', [sample.toString()]);
    await expectSqlError('SELECT trihex_children_start($1::bigint, 0)', [sample.toString()]);
  });
});

describe('PostgreSQL Layer B (PL/pgSQL floating-point port)', () => {
  it('trihex_lat_lng_to_cell matches all untagged points exactly and flags only 1-ULP libm seam ties', async () => {
    const vectors = readVectors<LatLngToCellVector>('latlng_to_cell.jsonl');
    const untaggedMismatches: string[] = [];
    const nonMidpointSeamMismatches: string[] = [];
    let totalMismatches = 0;

    for (let offset = 0; offset < vectors.length; offset += CHUNK) {
      const part = vectors.slice(offset, offset + CHUNK);
      const { rows } = await client.query(
        `SELECT trihex_lat_lng_to_cell(lat, lng, r)::text AS c
         FROM unnest($1::float8[], $2::float8[], $3::int[]) WITH ORDINALITY AS t(lat, lng, r, ord)
         ORDER BY ord`,
        [part.map((v) => v.lat), part.map((v) => v.lng), part.map((v) => v.res)]
      );
      rows.forEach((row, i) => {
        const v = part[i];
        const actual = hex(BigInt(row.c));
        if (actual !== v.cell) {
          totalMismatches++;
          const msg = `(${v.lat}, ${v.lng}, ${v.res})${v.tag ? ` [${v.tag}]` : ''}: ${actual} != ${v.cell}`;
          if (!v.tag) {
            untaggedMismatches.push(msg);
          } else if (!/^edge:\d+:t:0\.5/.test(v.tag)) {
            nonMidpointSeamMismatches.push(msg);
          }
        }
      });
    }
    // 100% of random global points and all non-midpoint seam/vertex/pole points must match bit-for-bit.
    assert.deepStrictEqual(
      untaggedMismatches,
      [],
      `${untaggedMismatches.length} untagged mismatches`
    );
    assert.deepStrictEqual(
      nonMidpointSeamMismatches,
      [],
      `${nonMidpointSeamMismatches.length} non-midpoint tagged mismatches`
    );
    // V8 vs glibc libm sin/cos can differ by 1 ULP on exact edge midpoints (3 points × 15 resolutions = 45).
    assert(
      totalMismatches <= 45,
      `unexpectedly high midpoint seam mismatch count: ${totalMismatches}`
    );

    await expectSqlError('SELECT trihex_lat_lng_to_cell(91, 0, 5)');
    await expectSqlError(`SELECT trihex_lat_lng_to_cell('NaN', 0, 5)`);
    await expectSqlError('SELECT trihex_lat_lng_to_cell(0, 0, 16)');
  });

  it('cell centers and boundaries match cell_geometry vectors within tolerance', async () => {
    const vectors = readVectors<CellGeometryVector>('cell_geometry.jsonl');
    for (const part of chunks(vectors)) {
      const { rows } = await client.query(
        `SELECT (c)[1] AS lat, (c)[0] AS lng,
                (b[1])[1] AS lat1, (b[1])[0] AS lng1,
                (b[2])[1] AS lat2, (b[2])[0] AS lng2,
                (b[3])[1] AS lat3, (b[3])[0] AS lng3
         FROM (SELECT ord, trihex_cell_to_lat_lng(id) AS c, trihex_cell_to_boundary(id) AS b
               FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id, ord)) s
         ORDER BY ord`,
        [part.map((v) => fromHex(v.cell).toString())]
      );
      rows.forEach((row, i) => {
        const v = part[i];
        assertCoordClose([row.lat, row.lng], v.center, `center(${v.cell})`);
        assertCoordClose([row.lat1, row.lng1], v.boundary[0], `boundary[0](${v.cell})`);
        assertCoordClose([row.lat2, row.lng2], v.boundary[1], `boundary[1](${v.cell})`);
        assertCoordClose([row.lat3, row.lng3], v.boundary[2], `boundary[2](${v.cell})`);
      });
    }
  });

  it('trihex_cell_neighbors matches neighbor vectors exactly (including order)', async () => {
    const vectors = readVectors<NeighborsVector>('neighbors.jsonl');
    const results = await mapIds<string[]>(
      vectors.map((v) => fromHex(v.cell).toString()),
      'trihex_cell_neighbors(id)::text[]'
    );
    vectors.forEach((v, i) => {
      assert.deepStrictEqual(
        results[i].map((n) => hex(BigInt(n))),
        v.neighbors,
        `neighbors(${v.cell})`
      );
    });
  });

  it('trihex_cell_disk matches cellDisk() (exact same cells, origin first)', async () => {
    const origins = [
      latLngToCell(6.5244, 3.3792, 9),
      latLngToCell(51.5074, -0.1278, 12),
      latLngToCell(0, 179.9999, 7),
      latLngToCell(89.9, 45, 6),
      latLngToCell(-33.8688, 151.2093, 3),
    ];
    const sortBigInts = (arr: bigint[]): bigint[] =>
      [...arr].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const origin of origins) {
      for (const k of [0, 1, 3]) {
        const { rows } = await client.query(
          'SELECT c::text FROM trihex_cell_disk($1::bigint, $2) AS c',
          [origin.toString(), k]
        );
        const pgCells = rows.map((r) => BigInt(r.c));
        const jsCells = cellDisk(origin, k);
        assert.strictEqual(pgCells[0], origin, `origin first for 0x${origin.toString(16)}`);
        assert.strictEqual(jsCells[0], origin, `js origin first for 0x${origin.toString(16)}`);
        assert.deepStrictEqual(
          sortBigInts(pgCells),
          sortBigInts(jsCells),
          `cellDisk(0x${origin.toString(16)}, ${k})`
        );
      }
    }
    await expectSqlError('SELECT * FROM trihex_cell_disk($1::bigint, 16)', [origins[0].toString()]);
  });

  it('trihex_cell_area and trihex_cell_perimeter match cell_area vectors (primal cells)', async () => {
    const vectors = readVectors<CellAreaVector>('cell_area.jsonl').filter(
      (v) => !isDualHex(v.cell)
    );
    assert(vectors.length > 100, 'expected primal area vectors');
    const { rows } = await client.query(
      `SELECT trihex_cell_area(id, 'rads2') AS sr, trihex_cell_area(id) AS m2,
              trihex_cell_area(id, 'km2') AS km2, trihex_cell_perimeter(id) AS pm,
              trihex_cell_perimeter(id, 'km') AS pkm
       FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id, ord) ORDER BY ord`,
      [vectors.map((v) => fromHex(v.cell).toString())]
    );
    rows.forEach((row, i) => {
      const v = vectors[i];
      const res = Number((fromHex(v.cell) >> 54n) & 15n);
      const ctx = `${v.cell} (res ${res})`;
      // At res >= 13, triangle edges are ~500m and area ~1e-8 rad², so 1-ULP differences between
      // V8 and glibc sin/cos magnify relative error to ~5e-8 (0.03 mm on perimeter).
      const metricTol = res <= 12 ? TOLERANCE.relativeMetric : 1e-7;
      assert(relErr(row.sr, v.rads2) <= metricTol, `area rads2 ${ctx}: ${row.sr} vs ${v.rads2}`);
      assert(relErr(row.m2, v.m2) <= metricTol, `area m2 ${ctx}: ${row.m2} vs ${v.m2}`);
      assert(relErr(row.km2 * 1e6, v.m2) <= metricTol, `area km2 ${ctx}`);
      assert(
        relErr(row.pm, v.perimeterM) <= metricTol,
        `perimeter ${ctx}: ${row.pm} vs ${v.perimeterM}`
      );
      assert(relErr(row.pkm * 1000, v.perimeterM) <= metricTol, `perimeter km ${ctx}`);
    });

    await expectSqlError(`SELECT trihex_cell_area($1::bigint, 'acres')`, [
      fromHex(vectors[0].cell).toString(),
    ]);
  });
});

describe('PostGIS helpers', () => {
  it('builds valid polygons and dissolves contiguous cells into one MultiPolygon', async () => {
    const parent = latLngToCell(6.5244, 3.3792, 6);
    const { rows } = await client.query(
      `WITH children AS (
         SELECT array_agg(c) AS ids
         FROM generate_series(trihex_children_start($1::bigint, 8), trihex_children_end($1::bigint, 8)) AS c
       )
       SELECT ST_IsValid(trihex_cell_to_geometry($1::bigint)) AS valid,
              GeometryType(trihex_cell_to_geometry($1::bigint)) AS gtype,
              ST_SRID(trihex_cell_to_geometry($1::bigint)) AS srid,
              ST_NPoints(trihex_cell_to_geometry($1::bigint)) AS npoints,
              GeometryType(trihex_cells_to_multipolygon(ids)) AS mtype,
              ST_NumGeometries(trihex_cells_to_multipolygon(ids)) AS nparts,
              array_length(ids, 1) AS nchildren,
              ST_Contains(trihex_cells_to_multipolygon(ids),
                          ST_SetSRID(trihex_cell_to_lat_lng($1::bigint)::geometry, 4326)) AS contains_center
       FROM children`,
      [parent.toString()]
    );
    const row = rows[0];
    assert.strictEqual(row.valid, true);
    assert.strictEqual(row.gtype, 'POLYGON');
    assert.strictEqual(row.srid, 4326);
    assert.strictEqual(row.npoints, 4);
    assert.strictEqual(row.mtype, 'MULTIPOLYGON');
    assert.strictEqual(row.nparts, 1);
    assert.strictEqual(row.nchildren, 16);
    assert.strictEqual(row.contains_center, true);
  });
});

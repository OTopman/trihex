# TriHex DuckDB Integration

TriHex ships pure SQL Layer A macros in `sql/duckdb/trihex_macros.sql` covering bitwise extraction, validation, parent lookup, dense children range bounds, and hex formatting.

```sql
.read node_modules/trihex/sql/duckdb/trihex_macros.sql

SELECT
  trihex_get_face(cell_id) AS face,
  trihex_get_resolution(cell_id) AS res,
  trihex_is_valid(cell_id) AS valid,
  trihex_to_string(cell_id) AS hex_id
FROM read_parquet('trips.parquet');
```

## Hierarchical Range Queries
```sql
SELECT *
FROM read_parquet('trips.parquet')
WHERE cell_id BETWEEN trihex_children_start(parent_id, 9)
                  AND trihex_children_end(parent_id, 9);
```

## Node.js Recipe (`@duckdb/node-api`)
Because `trihex` keeps zero runtime dependencies, it does not depend on `@duckdb/node-api`. In your application, bind `TriHex.latLngToCell` directly:

```ts
import { DuckDBInstance } from '@duckdb/node-api';
import { latLngToCell } from 'trihex';

const instance = await DuckDBInstance.create(':memory:');
const conn = await instance.connect();
await conn.run(await fs.promises.readFile('node_modules/trihex/sql/duckdb/trihex_macros.sql', 'utf8'));

// Compute cell IDs in JS when ingesting batches, then store as BIGINT (non-negative 63-bit).
const id = latLngToCell(6.5244, 3.3792, 9);
await conn.run('INSERT INTO pings VALUES ($1, $2, $3)', [6.5244, 3.3792, id]);
```

> A native DuckDB community extension is planned as part of the future C/Rust multi-language track.

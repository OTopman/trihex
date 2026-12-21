# TriHex ClickHouse Integration

TriHex ships both pure SQL Layer A UDFs (`sql/clickhouse/trihex_udfs.sql`) and a zero-dependency Node.js executable UDF (`sql/clickhouse/trihex-udf.mjs`) speaking ClickHouse's `TabSeparated` protocol.

## 1. Install SQL UDFs (Layer A)
```bash
clickhouse-client --multiquery < node_modules/trihex/sql/clickhouse/trihex_udfs.sql
```

## 2. Install Executable UDFs (Layer B)
Copy the built package (or `dist/` + `sql/clickhouse/trihex-udf.mjs`) to `/var/lib/clickhouse/user_scripts/trihex/` and copy `sql/clickhouse/trihex_functions.xml` to `/etc/clickhouse-server/trihex_functions.xml`.

## 3. Recommended `MergeTree` Schema
```sql
CREATE TABLE driver_pings (
    driver_id String,
    cell_id   Int64,
    lat       Float64,
    lng       Float64,
    ts        DateTime64(3)
) ENGINE = MergeTree()
ORDER BY (toStartOfHour(ts), cell_id);
```

Because TriHex IDs are strictly non-negative 63-bit integers, `Int64` sorting matches spatial Morton order with zero sign inversion.

# TriHex Cloud SQL Integration (BigQuery & Snowflake)

Both BigQuery and Snowflake run JavaScript UDFs, **neither accepts `INT64` values across the JS UDF boundary**. TriHex ships a minified IIFE bundle (`sql/cloud/trihex.udf.js`, built by `scripts/build.cjs`) plus SQL wrappers that pass cell IDs as 16-character lowercase hex strings and cast back to `INT64` / `NUMBER(19,0)`.

## BigQuery

1. Build and upload the UDF bundle:
   ```bash
   gcloud storage cp node_modules/trihex/sql/cloud/trihex.udf.js gs://YOUR_BUCKET/trihex.udf.js
   ```
2. Replace `YOUR_BUCKET` in `sql/cloud/bigquery/create_functions.sql` and run:
   ```bash
   bq query --use_legacy_sql=false < node_modules/trihex/sql/cloud/bigquery/create_functions.sql
   ```

### Worked Example: Hourly Demand Heatmap
```sql
SELECT
  TIMESTAMP_TRUNC(requested_at, HOUR) AS hour,
  trihex.lat_lng_to_cell(pickup_lat, pickup_lng, 8) AS cell_id,
  COUNT(*) AS trips
FROM `my_project.mobility.ride_requests`
WHERE requested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
GROUP BY hour, cell_id;
```

Cluster your table on `(cell_id)` for fast hierarchical range scans using `BETWEEN trihex.children_start(p, 8) AND trihex.children_end(p, 8)`.

## Snowflake

`sql/cloud/snowflake/create_functions.sql` embeds the minified bundle once inside `TRIHEX_JS` (cached in `globalThis.__TRIHEX__` across rows) and exposes pure SQL Layer A bitwise helpers (`TRIHEX_GET_FACE`, `TRIHEX_GET_RESOLUTION`, `TRIHEX_IS_DUAL`) alongside JavaScript-backed Layer B wrappers (`TRIHEX_LAT_LNG_TO_CELL`, `TRIHEX_CELL_TO_PARENT`, `TRIHEX_CELL_AREA`, `TRIHEX_CELL_TO_GEOGRAPHY`).

### Worked Example: Hourly Demand Heatmap
```sql
SELECT
  DATE_TRUNC('HOUR', requested_at) AS hour,
  TRIHEX_LAT_LNG_TO_CELL(pickup_lat, pickup_lng, 8) AS cell_id,
  COUNT(*) AS trips
FROM ride_requests
GROUP BY 1, 2;
```

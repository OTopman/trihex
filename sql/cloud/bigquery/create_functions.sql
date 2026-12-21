-- TriHex BigQuery functions.
--
-- 1. Upload the UDF bundle shipped in the npm package:
--      gcloud storage cp node_modules/trihex/sql/cloud/trihex.udf.js gs://YOUR_BUCKET/trihex.udf.js
-- 2. Replace `YOUR_BUCKET` below (and the `trihex` dataset name if desired), then run:
--      bq query --use_legacy_sql=false < node_modules/trihex/sql/cloud/bigquery/create_functions.sql
--
-- INT64 values cannot cross the JavaScript UDF boundary, so the JS functions
-- (*_hex / *_js) exchange 16-character hex strings and FLOAT64 numbers; the SQL
-- wrappers convert to and from INT64.

CREATE SCHEMA IF NOT EXISTS trihex;

-- ---------------------------------------------------------------------------
-- Hex <-> INT64 helpers (pure SQL)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trihex.from_hex(h STRING) RETURNS INT64 AS (
  CAST(CONCAT('0x', h) AS INT64)
);

CREATE OR REPLACE FUNCTION trihex.to_hex(id INT64) RETURNS STRING AS (
  FORMAT('%016x', id)
);

-- ---------------------------------------------------------------------------
-- Layer A (pure SQL bit operations)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trihex.get_face(id INT64) RETURNS INT64 AS ((id >> 58) & 31);

CREATE OR REPLACE FUNCTION trihex.get_resolution(id INT64) RETURNS INT64 AS ((id >> 54) & 15);

CREATE OR REPLACE FUNCTION trihex.is_dual(id INT64) RETURNS BOOL AS (((id >> 53) & 1) = 1);

-- Dense descendant range at target_res (primal cells): use with BETWEEN.
CREATE OR REPLACE FUNCTION trihex.children_start(id INT64, target_res INT64) RETURNS INT64 AS (
  (((id >> 58) & 31) << 58)
  | (target_res << 54)
  | ((id & 18014398509481983) << (2 * (target_res - ((id >> 54) & 15))))
);

CREATE OR REPLACE FUNCTION trihex.children_end(id INT64, target_res INT64) RETURNS INT64 AS (
  trihex.children_start(id, target_res) + (1 << (2 * (target_res - ((id >> 54) & 15)))) - 1
);

-- ---------------------------------------------------------------------------
-- Layer B (JavaScript UDF library)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trihex.lat_lng_to_cell_hex(lat FLOAT64, lng FLOAT64, res FLOAT64)
RETURNS STRING LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.latLngToCellHex(lat, lng, res);""";

CREATE OR REPLACE FUNCTION trihex.lat_lng_to_cell(lat FLOAT64, lng FLOAT64, res INT64) RETURNS INT64 AS (
  trihex.from_hex(trihex.lat_lng_to_cell_hex(lat, lng, CAST(res AS FLOAT64)))
);

CREATE OR REPLACE FUNCTION trihex.lat_lng_to_dual_cell_hex(lat FLOAT64, lng FLOAT64, res FLOAT64)
RETURNS STRING LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.latLngToDualCellHex(lat, lng, res);""";

CREATE OR REPLACE FUNCTION trihex.lat_lng_to_dual_cell(lat FLOAT64, lng FLOAT64, res INT64) RETURNS INT64 AS (
  trihex.from_hex(trihex.lat_lng_to_dual_cell_hex(lat, lng, CAST(res AS FLOAT64)))
);

CREATE OR REPLACE FUNCTION trihex.cell_to_lat_lng_js(h STRING)
RETURNS STRUCT<lat FLOAT64, lng FLOAT64> LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellToLatLngObj(h);""";

CREATE OR REPLACE FUNCTION trihex.cell_to_lat_lng(id INT64) RETURNS STRUCT<lat FLOAT64, lng FLOAT64> AS (
  trihex.cell_to_lat_lng_js(trihex.to_hex(id))
);

CREATE OR REPLACE FUNCTION trihex.cell_to_parent_hex(h STRING, target_res FLOAT64)
RETURNS STRING LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellToParentHex(h, target_res);""";

CREATE OR REPLACE FUNCTION trihex.cell_to_parent(id INT64, target_res INT64) RETURNS INT64 AS (
  trihex.from_hex(trihex.cell_to_parent_hex(trihex.to_hex(id), CAST(target_res AS FLOAT64)))
);

CREATE OR REPLACE FUNCTION trihex.cell_neighbors_hex(h STRING)
RETURNS ARRAY<STRING> LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellNeighborsHex(h);""";

CREATE OR REPLACE FUNCTION trihex.cell_neighbors(id INT64) RETURNS ARRAY<INT64> AS (
  ARRAY(SELECT trihex.from_hex(n) FROM UNNEST(trihex.cell_neighbors_hex(trihex.to_hex(id))) AS n WITH OFFSET o ORDER BY o)
);

CREATE OR REPLACE FUNCTION trihex.cell_disk_hex(h STRING, k FLOAT64)
RETURNS ARRAY<STRING> LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellDiskHex(h, k);""";

CREATE OR REPLACE FUNCTION trihex.cell_disk(id INT64, k INT64) RETURNS ARRAY<INT64> AS (
  ARRAY(SELECT trihex.from_hex(n) FROM UNNEST(trihex.cell_disk_hex(trihex.to_hex(id), CAST(k AS FLOAT64))) AS n WITH OFFSET o ORDER BY o)
);

CREATE OR REPLACE FUNCTION trihex.cell_area_js(h STRING, unit STRING)
RETURNS FLOAT64 LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellAreaValue(h, unit);""";

CREATE OR REPLACE FUNCTION trihex.cell_area(id INT64, unit STRING) RETURNS FLOAT64 AS (
  trihex.cell_area_js(trihex.to_hex(id), unit)
);

CREATE OR REPLACE FUNCTION trihex.cell_to_geojson_js(h STRING)
RETURNS STRING LANGUAGE js
OPTIONS (library = ['gs://YOUR_BUCKET/trihex.udf.js'])
AS r"""return TriHexLib.cellToGeoJSONString(h);""";

CREATE OR REPLACE FUNCTION trihex.cell_to_geography(id INT64) RETURNS GEOGRAPHY AS (
  ST_GEOGFROMGEOJSON(trihex.cell_to_geojson_js(trihex.to_hex(id)))
);

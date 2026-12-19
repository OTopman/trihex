-- TriHex ClickHouse SQL UDFs (Layer A: pure 64-bit integer operations).
--
-- Usage:
--   clickhouse-client --multiquery < node_modules/trihex/sql/clickhouse/trihex_udfs.sql
--
-- Bit layout (63-bit signed-safe Int64, sign bit always 0):
--   bits 58-62 face (0..19) | bits 54-57 resolution (0..15) | bit 53 dual flag
--   primal: bits 0..(2*res-1) Morton code, all other low bits zero
--   dual:   bits 26-41 I, bits 10-25 J, bits 42-52 and 0-9 zero

CREATE FUNCTION IF NOT EXISTS trihex_get_face AS (id) ->
  toUInt8(bitAnd(bitShiftRight(id, 58), 31));

CREATE FUNCTION IF NOT EXISTS trihex_get_resolution AS (id) ->
  toUInt8(bitAnd(bitShiftRight(id, 54), 15));

CREATE FUNCTION IF NOT EXISTS trihex_is_dual AS (id) ->
  bitAnd(bitShiftRight(id, 53), 1) = 1;

CREATE FUNCTION IF NOT EXISTS trihex_is_primal AS (id) ->
  bitAnd(bitShiftRight(id, 53), 1) = 0;

CREATE FUNCTION IF NOT EXISTS trihex_get_morton AS (id) ->
  bitAnd(id, toInt64(18014398509481983));

CREATE FUNCTION IF NOT EXISTS trihex_is_valid AS (id) ->
  id >= 0
  AND bitAnd(bitShiftRight(id, 58), 31) <= 19
  AND if(
    bitAnd(bitShiftRight(id, 53), 1) = 1,
    bitAnd(bitShiftRight(id, 42), 2047) = 0
      AND bitAnd(id, 1023) = 0
      AND (bitAnd(bitShiftRight(id, 26), 65535) + bitAnd(bitShiftRight(id, 10), 65535))
          <= bitShiftLeft(toInt64(1), bitAnd(bitShiftRight(id, 54), 15)),
    bitAnd(id, toInt64(18014398509481983)) <= if(
      bitAnd(bitShiftRight(id, 54), 15) = 0,
      toInt64(0),
      bitShiftLeft(toInt64(1), bitAnd(bitShiftRight(id, 54), 15) * 2) - 1
    )
  );

CREATE FUNCTION IF NOT EXISTS trihex_cell_to_parent AS (id, target_res) ->
  toInt64(
    bitOr(
      bitOr(
        bitShiftLeft(bitAnd(bitShiftRight(id, 58), 31), 58),
        bitShiftLeft(toInt64(target_res), 54)
      ),
      bitShiftRight(
        bitAnd(id, toInt64(18014398509481983)),
        (bitAnd(bitShiftRight(id, 54), 15) - target_res) * 2
      )
    )
  );

CREATE FUNCTION IF NOT EXISTS trihex_children_start AS (id, target_res) ->
  toInt64(
    bitOr(
      bitOr(
        bitShiftLeft(bitAnd(bitShiftRight(id, 58), 31), 58),
        bitShiftLeft(toInt64(target_res), 54)
      ),
      bitShiftLeft(
        bitAnd(id, toInt64(18014398509481983)),
        (target_res - bitAnd(bitShiftRight(id, 54), 15)) * 2
      )
    )
  );

CREATE FUNCTION IF NOT EXISTS trihex_children_end AS (id, target_res) ->
  toInt64(
    trihex_children_start(id, target_res)
    + bitShiftLeft(toInt64(1), (target_res - bitAnd(bitShiftRight(id, 54), 15)) * 2)
    - 1
  );

CREATE FUNCTION IF NOT EXISTS trihex_to_string AS (id) ->
  lower(hex(toUInt64(id)));

-- TriHex DuckDB SQL macros (Layer A: pure 64-bit integer operations).
--
-- Usage:
--   .read node_modules/trihex/sql/duckdb/trihex_macros.sql
--
-- Bit layout (63-bit signed-safe BIGINT, sign bit always 0):
--   bits 58-62 face (0..19) | bits 54-57 resolution (0..15) | bit 53 dual flag
--   primal: bits 0..(2*res-1) Morton code, all other low bits zero
--   dual:   bits 26-41 I, bits 10-25 J, bits 42-52 and 0-9 zero

CREATE OR REPLACE MACRO trihex_get_face(id) AS ((id >> 58) & 31)::INTEGER;

CREATE OR REPLACE MACRO trihex_get_resolution(id) AS ((id >> 54) & 15)::INTEGER;

CREATE OR REPLACE MACRO trihex_is_dual(id) AS ((id >> 53) & 1) = 1;

CREATE OR REPLACE MACRO trihex_is_primal(id) AS ((id >> 53) & 1) = 0;

CREATE OR REPLACE MACRO trihex_get_morton(id) AS (id & 18014398509481983::BIGINT);

CREATE OR REPLACE MACRO trihex_is_valid(id) AS (
  id >= 0
  AND ((id >> 58) & 31) <= 19
  AND CASE
    WHEN ((id >> 53) & 1) = 1 THEN
      ((id >> 42) & 2047) = 0
      AND (id & 1023) = 0
      AND (((id >> 26) & 65535) + ((id >> 10) & 65535))
          <= (1::BIGINT << ((id >> 54) & 15))
    ELSE
      (id & 18014398509481983::BIGINT) <= CASE
        WHEN ((id >> 54) & 15) = 0 THEN 0::BIGINT
        ELSE (1::BIGINT << (((id >> 54) & 15) * 2)) - 1
      END
  END
);

CREATE OR REPLACE MACRO trihex_cell_to_parent(id, target_res) AS (
  (trihex_get_face(id)::BIGINT << 58)
  | (target_res::BIGINT << 54)
  | (trihex_get_morton(id) >> ((trihex_get_resolution(id) - target_res) * 2))
);

CREATE OR REPLACE MACRO trihex_children_start(id, target_res) AS (
  (trihex_get_face(id)::BIGINT << 58)
  | (target_res::BIGINT << 54)
  | (trihex_get_morton(id) << ((target_res - trihex_get_resolution(id)) * 2))
);

CREATE OR REPLACE MACRO trihex_children_end(id, target_res) AS (
  trihex_children_start(id, target_res)
  + (1::BIGINT << ((target_res - trihex_get_resolution(id)) * 2)) - 1
);

CREATE OR REPLACE MACRO trihex_to_string(id) AS (
  lpad(lower(printf('%x', id)), 16, '0')
);

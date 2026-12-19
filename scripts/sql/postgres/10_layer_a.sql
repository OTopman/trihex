-- ============================================================================
-- Layer A: pure SQL, integer-only accessors and hierarchy operations.
-- These are bit operations only (no floating point), so they run at native
-- speed, are inlinable by the planner, and are usable in expression indexes.
--
-- Bit layout (63-bit, sign bit always 0):
--   bits 58-62 face (0..19) | bits 54-57 resolution (0..15) | bit 53 dual flag
--   primal: bits 0..(2*res-1) Morton code, all other low bits zero
--   dual:   bits 26-41 I, bits 10-25 J, bits 42-52 and 0-9 zero
-- ============================================================================

CREATE OR REPLACE FUNCTION trihex_get_face(id bigint) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT ((id >> 58) & 31)::integer $$;

CREATE OR REPLACE FUNCTION trihex_get_resolution(id bigint) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT ((id >> 54) & 15)::integer $$;

CREATE OR REPLACE FUNCTION trihex_is_dual(id bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT ((id >> 53) & 1) = 1 $$;

CREATE OR REPLACE FUNCTION trihex_is_primal(id bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT ((id >> 53) & 1) = 0 $$;

-- Low 54 bits (Morton code for primal cells).
CREATE OR REPLACE FUNCTION trihex_get_morton(id bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT id & 18014398509481983 $$;

-- Mirrors validateCellId() in src/validation.ts, including reserved/padding bit rejection.
CREATE OR REPLACE FUNCTION trihex_is_valid(id bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT id >= 0
    AND ((id >> 58) & 31) <= 19
    AND CASE
      WHEN ((id >> 53) & 1) = 1 THEN
        ((id >> 42) & 2047) = 0
        AND (id & 1023) = 0
        AND (((id >> 26) & 65535) + ((id >> 10) & 65535))
            <= (1::bigint << (((id >> 54) & 15)::integer))
      ELSE
        (id & 18014398509481983) <= CASE
          WHEN ((id >> 54) & 15) = 0 THEN 0::bigint
          ELSE (1::bigint << ((((id >> 54) & 15) * 2)::integer)) - 1
        END
    END
$$;

-- Internal: raises invalid_parameter_value unless id is a valid primal cell.
CREATE OR REPLACE FUNCTION trihex__assert_primal(id bigint) RETURNS void
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
BEGIN
  IF NOT trihex_is_valid(id) THEN
    RAISE EXCEPTION 'Invalid TriHexId 0x%', lpad(to_hex(id), 16, '0')
      USING ERRCODE = '22023';
  END IF;
  IF trihex_is_dual(id) THEN
    RAISE EXCEPTION 'Expected primal triangle cell ID, received dual Voronoi cell ID 0x%',
      lpad(to_hex(id), 16, '0') USING ERRCODE = '22023';
  END IF;
END
$$;

-- Internal: raises invalid_parameter_value unless 0 <= res <= 15.
CREATE OR REPLACE FUNCTION trihex__assert_resolution(res integer) RETURNS void
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
BEGIN
  IF res < 0 OR res > 15 THEN
    RAISE EXCEPTION 'Resolution % is invalid. Must be an integer between 0 and 15', res
      USING ERRCODE = '22023';
  END IF;
END
$$;

-- Parent at target_res (defaults to res - 1). Exact Morton bit shift.
CREATE OR REPLACE FUNCTION trihex_cell_to_parent(id bigint, target_res integer DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
AS $$
DECLARE
  res integer;
  tr integer;
BEGIN
  IF id IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM trihex__assert_primal(id);
  res := trihex_get_resolution(id);
  tr := COALESCE(target_res, res - 1);
  PERFORM trihex__assert_resolution(tr);
  IF tr > res THEN
    RAISE EXCEPTION 'Target resolution % must be <= current resolution %', tr, res
      USING ERRCODE = '22023';
  END IF;
  RETURN (trihex_get_face(id)::bigint << 58)
       | (tr::bigint << 54)
       | (trihex_get_morton(id) >> ((res - tr) * 2));
END
$$;

-- First descendant at target_res (inclusive lower bound of the dense range).
CREATE OR REPLACE FUNCTION trihex_children_start(id bigint, target_res integer) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  res integer;
BEGIN
  PERFORM trihex__assert_primal(id);
  PERFORM trihex__assert_resolution(target_res);
  res := trihex_get_resolution(id);
  IF target_res < res THEN
    RAISE EXCEPTION 'Target resolution % must be >= current resolution %', target_res, res
      USING ERRCODE = '22023';
  END IF;
  RETURN (trihex_get_face(id)::bigint << 58)
       | (target_res::bigint << 54)
       | (trihex_get_morton(id) << ((target_res - res) * 2));
END
$$;

-- Last descendant at target_res (inclusive upper bound of the dense range).
CREATE OR REPLACE FUNCTION trihex_children_end(id bigint, target_res integer) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  res integer;
BEGIN
  res := trihex_get_resolution(id);
  RETURN trihex_children_start(id, target_res)
       + (1::bigint << ((target_res - res) * 2)) - 1;
END
$$;

-- Dense descendant range: end - start + 1 = 4^(target_res - res).
-- Use with: WHERE cell_id <@ trihex_children_range(parent, 9)
--       or: WHERE cell_id BETWEEN trihex_children_start(p, 9) AND trihex_children_end(p, 9)
CREATE OR REPLACE FUNCTION trihex_children_range(id bigint, target_res integer) RETURNS int8range
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT int8range(trihex_children_start(id, target_res), trihex_children_end(id, target_res), '[]')
$$;

-- Canonical 16-character lowercase hexadecimal string (matches cellToString()).
CREATE OR REPLACE FUNCTION trihex_to_string(id bigint) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
BEGIN
  IF NOT trihex_is_valid(id) THEN
    RAISE EXCEPTION 'Invalid TriHexId 0x%', lpad(to_hex(id), 16, '0') USING ERRCODE = '22023';
  END IF;
  RETURN lpad(to_hex(id), 16, '0');
END
$$;

-- Parses an (optionally 0x-prefixed) hexadecimal string (matches stringToCell()).
CREATE OR REPLACE FUNCTION trihex_from_string(s text) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  clean text := btrim(s);
  id bigint;
BEGIN
  IF clean !~ '^(0x)?[0-9a-fA-F]{1,16}$' THEN
    RAISE EXCEPTION 'Invalid TriHexId hexadecimal format: "%"', s USING ERRCODE = '22P02';
  END IF;
  IF left(clean, 2) = '0x' THEN
    clean := substr(clean, 3);
  END IF;
  id := ('x' || lpad(clean, 16, '0'))::bit(64)::bigint;
  IF NOT trihex_is_valid(id) THEN
    RAISE EXCEPTION 'Invalid TriHexId 0x%', lower(lpad(clean, 16, '0')) USING ERRCODE = '22023';
  END IF;
  RETURN id;
END
$$;

-- ============================================================================
-- Layer B: PL/pgSQL floating-point port of the TypeScript reference.
-- Every arithmetic expression mirrors src/icosahedron.ts, src/triangle-quadtree.ts,
-- src/adjacency.ts and src/spatial-metrics.ts operation-for-operation (same
-- operand order, same constants) so IEEE 754 results match the JS reference.
-- Primal triangle cells only in this version.
-- ============================================================================

-- Internal: Cartesian unit vector of (lat, lng) in degrees. Mirrors geoToVector3D().
CREATE OR REPLACE FUNCTION trihex__geo_to_vec(
  lat double precision, lng double precision,
  OUT x double precision, OUT y double precision, OUT z double precision)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  phi double precision := lat * trihex__deg2rad();
  lambda double precision := lng * trihex__deg2rad();
  cos_phi double precision := cos(phi);
BEGIN
  x := cos_phi * cos(lambda);
  y := cos_phi * sin(lambda);
  z := sin(phi);
END
$$;

-- Internal: (lat, lng) in degrees of a 3D vector. Mirrors vector3DToGeo().
CREATE OR REPLACE FUNCTION trihex__vec_to_geo(
  vx double precision, vy double precision, vz double precision,
  OUT lat double precision, OUT lng double precision)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  len double precision := sqrt(vx * vx + vy * vy + vz * vz);
  x double precision;
  y double precision;
  z double precision;
BEGIN
  IF len < 1e-15::double precision THEN
    lat := 0;
    lng := 0;
    RETURN;
  END IF;
  x := vx / len;
  y := vy / len;
  z := greatest(-1::double precision, least(1::double precision, vz / len));
  lat := asin(z) * trihex__rad2deg();
  lng := atan2(y, x) * trihex__rad2deg();
END
$$;

-- Internal: icosahedron face + barycentric (u, v) of a unit vector. Mirrors projectToFace().
CREATE OR REPLACE FUNCTION trihex__project(
  vx double precision, vy double precision, vz double precision,
  OUT face integer, OUT u double precision, OUT v double precision)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  fd double precision[] := trihex__face_data();
  best_face integer := 0;
  best_min double precision := '-Infinity';
  best_u double precision := 0;
  best_v double precision := 0;
  f integer;
  p_dot_n double precision;
  scale double precision;
  qx double precision; qy double precision; qz double precision;
  qpx double precision; qpy double precision; qpz double precision;
  d20 double precision; d21 double precision;
  uu double precision; vv double precision; ww double precision;
  min_bary double precision;
  cu double precision; cv double precision; s double precision;
BEGIN
  FOR f IN 0..19 LOOP
    -- fd layout per face: 1-3 normal, 4-6 v0, 7-9 v1, 10-12 v2, 13-15 e1, 16-18 e2,
    --                     19 d=v0.n, 20 d00, 21 d01, 22 d11, 23 denom
    p_dot_n := vx * fd[f + 1][1] + vy * fd[f + 1][2] + vz * fd[f + 1][3];
    IF p_dot_n <= 0.05::double precision THEN
      CONTINUE;
    END IF;
    scale := fd[f + 1][19] / p_dot_n;
    qx := vx * scale;
    qy := vy * scale;
    qz := vz * scale;
    qpx := qx - fd[f + 1][4];
    qpy := qy - fd[f + 1][5];
    qpz := qz - fd[f + 1][6];
    d20 := qpx * fd[f + 1][13] + qpy * fd[f + 1][14] + qpz * fd[f + 1][15];
    d21 := qpx * fd[f + 1][16] + qpy * fd[f + 1][17] + qpz * fd[f + 1][18];
    IF abs(fd[f + 1][23]) < 1e-12::double precision THEN
      CONTINUE;
    END IF;
    uu := (fd[f + 1][22] * d20 - fd[f + 1][21] * d21) / fd[f + 1][23];
    vv := (fd[f + 1][20] * d21 - fd[f + 1][21] * d20) / fd[f + 1][23];
    ww := 1 - uu - vv;
    min_bary := least(uu, vv, ww);

    IF min_bary >= -1e-9::double precision THEN
      cu := greatest(0::double precision, least(1::double precision, uu));
      cv := greatest(0::double precision, least(1::double precision, vv));
      IF cu + cv > 1 THEN
        s := cu + cv;
        cu := cu / s;
        cv := cv / s;
      END IF;
      face := f;
      u := cu;
      v := cv;
      RETURN;
    END IF;

    IF min_bary > best_min THEN
      best_min := min_bary;
      best_face := f;
      best_u := greatest(0::double precision, least(1::double precision, uu));
      best_v := greatest(0::double precision, least(1::double precision, vv));
    END IF;
  END LOOP;

  IF best_u + best_v > 1 THEN
    s := best_u + best_v;
    best_u := best_u / s;
    best_v := best_v / s;
  END IF;
  face := best_face;
  u := best_u;
  v := best_v;
END
$$;

-- Internal: Morton code of barycentric (u, v) at res. Mirrors barycentricToMorton().
CREATE OR REPLACE FUNCTION trihex__bary_to_morton(
  u double precision, v double precision, res integer)
RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  a_u double precision := 0; a_v double precision := 0;
  b_u double precision := 1; b_v double precision := 0;
  c_u double precision := 0; c_v double precision := 1;
  e1u double precision; e1v double precision;
  e2u double precision; e2v double precision;
  du double precision; dv double precision;
  det double precision;
  w_a double precision; w_b double precision; w_c double precision;
  mab_u double precision; mab_v double precision;
  mbc_u double precision; mbc_v double precision;
  mca_u double precision; mca_v double precision;
  quad integer;
  morton bigint := 0;
  r integer;
BEGIN
  FOR r IN 1..res LOOP
    e1u := b_u - a_u; e1v := b_v - a_v;
    e2u := c_u - a_u; e2v := c_v - a_v;
    du := u - a_u; dv := v - a_v;

    det := e1u * e2v - e1v * e2u;
    IF abs(det) > 1e-15::double precision THEN
      w_b := (du * e2v - dv * e2u) / det;
      w_c := (e1u * dv - e1v * du) / det;
    ELSE
      w_b := 0;
      w_c := 0;
    END IF;
    w_a := 1 - w_b - w_c;

    mab_u := (a_u + b_u) * 0.5::double precision; mab_v := (a_v + b_v) * 0.5::double precision;
    mbc_u := (b_u + c_u) * 0.5::double precision; mbc_v := (b_v + c_v) * 0.5::double precision;
    mca_u := (c_u + a_u) * 0.5::double precision; mca_v := (c_v + a_v) * 0.5::double precision;

    IF w_a >= 0.5::double precision THEN
      quad := 0;
      b_u := mab_u; b_v := mab_v;
      c_u := mca_u; c_v := mca_v;
    ELSIF w_b >= 0.5::double precision THEN
      quad := 1;
      a_u := mab_u; a_v := mab_v;
      c_u := mbc_u; c_v := mbc_v;
    ELSIF w_c >= 0.5::double precision THEN
      quad := 2;
      a_u := mca_u; a_v := mca_v;
      b_u := mbc_u; b_v := mbc_v;
    ELSE
      quad := 3;
      a_u := mab_u; a_v := mab_v;
      b_u := mbc_u; b_v := mbc_v;
      c_u := mca_u; c_v := mca_v;
    END IF;

    morton := (morton << 2) | quad;
  END LOOP;
  RETURN morton;
END
$$;

-- Internal: barycentric corners [a_u, a_v, b_u, b_v, c_u, c_v] of a Morton code.
-- Mirrors mortonToCorners().
CREATE OR REPLACE FUNCTION trihex__morton_to_corners(morton bigint, res integer)
RETURNS double precision[]
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  a_u double precision := 0; a_v double precision := 0;
  b_u double precision := 1; b_v double precision := 0;
  c_u double precision := 0; c_v double precision := 1;
  mab_u double precision; mab_v double precision;
  mbc_u double precision; mbc_v double precision;
  mca_u double precision; mca_v double precision;
  quad integer;
  r integer;
BEGIN
  FOR r IN REVERSE (res - 1)..0 LOOP
    quad := ((morton >> (r * 2)) & 3)::integer;

    mab_u := (a_u + b_u) * 0.5::double precision; mab_v := (a_v + b_v) * 0.5::double precision;
    mbc_u := (b_u + c_u) * 0.5::double precision; mbc_v := (b_v + c_v) * 0.5::double precision;
    mca_u := (c_u + a_u) * 0.5::double precision; mca_v := (c_v + a_v) * 0.5::double precision;

    IF quad = 0 THEN
      b_u := mab_u; b_v := mab_v;
      c_u := mca_u; c_v := mca_v;
    ELSIF quad = 1 THEN
      a_u := mab_u; a_v := mab_v;
      c_u := mbc_u; c_v := mbc_v;
    ELSIF quad = 2 THEN
      a_u := mca_u; a_v := mca_v;
      b_u := mbc_u; b_v := mbc_v;
    ELSE
      a_u := mab_u; a_v := mab_v;
      b_u := mbc_u; b_v := mbc_v;
      c_u := mca_u; c_v := mca_v;
    END IF;
  END LOOP;
  RETURN ARRAY[a_u, a_v, b_u, b_v, c_u, c_v];
END
$$;

-- Internal: (lat, lng) of barycentric (u, v) on a face. Mirrors inverseProjectFromFace().
CREATE OR REPLACE FUNCTION trihex__inverse_project(
  face integer, u double precision, v double precision,
  OUT lat double precision, OUT lng double precision)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  fd double precision[] := trihex__face_data();
  w double precision := 1 - u - v;
  g record;
BEGIN
  SELECT * INTO g FROM trihex__vec_to_geo(
    w * fd[face + 1][4] + u * fd[face + 1][7] + v * fd[face + 1][10],
    w * fd[face + 1][5] + u * fd[face + 1][8] + v * fd[face + 1][11],
    w * fd[face + 1][6] + u * fd[face + 1][9] + v * fd[face + 1][12]);
  lat := g.lat;
  lng := g.lng;
END
$$;

-- Internal: packs face, resolution and Morton code into a primal TriHexId.
CREATE OR REPLACE FUNCTION trihex__pack(face integer, res integer, morton bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT (face::bigint << 58) | (res::bigint << 54) | morton $$;

-- Primal TriHexId containing (lat, lng) at res. Mirrors TriHex.latLngToCell().
CREATE OR REPLACE FUNCTION trihex_lat_lng_to_cell(
  lat double precision, lng double precision, res integer)
RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  vec record;
  proj record;
BEGIN
  IF lat = 'NaN'::double precision OR lng = 'NaN'::double precision
     OR lat IN ('Infinity', '-Infinity') OR lng IN ('Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Coordinates must be finite numbers. Received lat=%, lng=%', lat, lng
      USING ERRCODE = '22023';
  END IF;
  IF lat < -90 OR lat > 90 OR lng < -180 OR lng > 180 THEN
    RAISE EXCEPTION 'Coordinates out of bounds: lat=% (must be [-90, 90]), lng=% (must be [-180, 180])',
      lat, lng USING ERRCODE = '22023';
  END IF;
  PERFORM trihex__assert_resolution(res);

  SELECT * INTO vec FROM trihex__geo_to_vec(lat, lng);
  SELECT * INTO proj FROM trihex__project(vec.x, vec.y, vec.z);
  RETURN trihex__pack(proj.face, res, trihex__bary_to_morton(proj.u, proj.v, res));
END
$$;

-- Cell center as point(x = lng, y = lat). Mirrors cellToLatLng().
CREATE OR REPLACE FUNCTION trihex_cell_to_lat_lng(id bigint) RETURNS point
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  res integer;
  c double precision[];
  g record;
BEGIN
  PERFORM trihex__assert_primal(id);
  res := trihex_get_resolution(id);
  c := trihex__morton_to_corners(trihex_get_morton(id), res);
  SELECT * INTO g FROM trihex__inverse_project(
    trihex_get_face(id), (c[1] + c[3] + c[5]) / 3, (c[2] + c[4] + c[6]) / 3);
  RETURN point(g.lng, g.lat);
END
$$;

-- The 3 boundary vertices as point(x = lng, y = lat)[]. Mirrors cellToBoundary().
CREATE OR REPLACE FUNCTION trihex_cell_to_boundary(id bigint) RETURNS point[]
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  face integer;
  c double precision[];
  g1 record; g2 record; g3 record;
BEGIN
  PERFORM trihex__assert_primal(id);
  face := trihex_get_face(id);
  c := trihex__morton_to_corners(trihex_get_morton(id), trihex_get_resolution(id));
  SELECT * INTO g1 FROM trihex__inverse_project(face, c[1], c[2]);
  SELECT * INTO g2 FROM trihex__inverse_project(face, c[3], c[4]);
  SELECT * INTO g3 FROM trihex__inverse_project(face, c[5], c[6]);
  RETURN ARRAY[point(g1.lng, g1.lat), point(g2.lng, g2.lat), point(g3.lng, g3.lat)];
END
$$;

-- The 3 edge-adjacent cells (including across face seams). Mirrors getCellNeighbors().
CREATE OR REPLACE FUNCTION trihex_cell_neighbors(id bigint) RETURNS bigint[]
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  fen integer[] := trihex__edge_neighbors();
  face integer;
  res integer;
  c double precision[];
  center_u double precision;
  center_v double precision;
  p1u double precision; p1v double precision;
  p2u double precision; p2v double precision;
  mid_u double precision; mid_v double precision;
  on_b0 boolean; on_b1 boolean; on_b2 boolean;
  face_edge integer;
  n_face integer;
  n_edge integer;
  t double precision;
  n_t double precision;
  n_u double precision;
  n_v double precision;
  eps double precision;
  out_ids bigint[] := ARRAY[]::bigint[];
  e integer;
BEGIN
  PERFORM trihex__assert_primal(id);
  face := trihex_get_face(id);
  res := trihex_get_resolution(id);

  IF res = 0 THEN
    RETURN ARRAY[
      trihex__pack(fen[face + 1][1], 0, 0),
      trihex__pack(fen[face + 1][3], 0, 0),
      trihex__pack(fen[face + 1][5], 0, 0)];
  END IF;

  c := trihex__morton_to_corners(trihex_get_morton(id), res);
  center_u := (c[1] + c[3] + c[5]) / 3;
  center_v := (c[2] + c[4] + c[6]) / 3;

  FOR e IN 0..2 LOOP
    -- edges: [a, b], [b, c], [c, a]
    p1u := c[e * 2 + 1];
    p1v := c[e * 2 + 2];
    p2u := c[((e + 1) % 3) * 2 + 1];
    p2v := c[((e + 1) % 3) * 2 + 2];
    mid_u := (p1u + p2u) * 0.5::double precision;
    mid_v := (p1v + p2v) * 0.5::double precision;

    on_b0 := p1v < 1e-12::double precision AND p2v < 1e-12::double precision;
    on_b1 := abs(p1u + p1v - 1) < 1e-12::double precision
         AND abs(p2u + p2v - 1) < 1e-12::double precision;
    on_b2 := p1u < 1e-12::double precision AND p2u < 1e-12::double precision;

    IF on_b0 OR on_b1 OR on_b2 THEN
      face_edge := CASE WHEN on_b0 THEN 0 WHEN on_b1 THEN 1 ELSE 2 END;
      n_face := fen[face + 1][face_edge * 2 + 1];
      n_edge := fen[face + 1][face_edge * 2 + 2];

      IF face_edge = 0 THEN
        t := mid_u;
      ELSIF face_edge = 1 THEN
        t := mid_v;
      ELSE
        t := 1 - mid_v;
      END IF;
      n_t := 1 - t;

      IF n_edge = 0 THEN
        n_u := n_t;
        n_v := 0;
      ELSIF n_edge = 1 THEN
        n_u := 1 - n_t;
        n_v := n_t;
      ELSE
        n_u := 0;
        n_v := 1 - n_t;
      END IF;

      eps := 1e-5::double precision / (1 << res);
      out_ids := out_ids || trihex__pack(
        n_face, res,
        trihex__bary_to_morton(
          n_u + ((1::double precision / 3) - n_u) * eps,
          n_v + ((1::double precision / 3) - n_v) * eps,
          res));
    ELSE
      eps := 1e-4::double precision;
      out_ids := out_ids || trihex__pack(
        face, res,
        trihex__bary_to_morton(
          mid_u + (mid_u - center_u) * eps,
          mid_v + (mid_v - center_v) * eps,
          res));
    END IF;
  END LOOP;

  RETURN out_ids;
END
$$;

-- Breadth-first disk of cells within k edge hops (origin first). Mirrors cellDisk().
CREATE OR REPLACE FUNCTION trihex_cell_disk(id bigint, k integer) RETURNS SETOF bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE ROWS 64
AS $$
DECLARE
  visited bigint[] := ARRAY[id];
  frontier bigint[] := ARRAY[id];
  next_frontier bigint[];
  cell bigint;
  nb bigint;
  dist integer;
BEGIN
  PERFORM trihex__assert_primal(id);
  IF k < 0 OR k > 15 THEN
    RAISE EXCEPTION 'Radius % must be between 0 and 15', k USING ERRCODE = '22023';
  END IF;

  RETURN NEXT id;
  FOR dist IN 1..k LOOP
    next_frontier := ARRAY[]::bigint[];
    FOREACH cell IN ARRAY frontier LOOP
      FOREACH nb IN ARRAY trihex_cell_neighbors(cell) LOOP
        IF NOT nb = ANY (visited) THEN
          visited := visited || nb;
          next_frontier := next_frontier || nb;
          RETURN NEXT nb;
        END IF;
      END LOOP;
    END LOOP;
    frontier := next_frontier;
  END LOOP;
END
$$;

-- Internal: normalizes a 3D vector. Mirrors normalize() (sqrt in place of Math.hypot).
CREATE OR REPLACE FUNCTION trihex__normalize(
  vx double precision, vy double precision, vz double precision,
  OUT x double precision, OUT y double precision, OUT z double precision)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  len double precision := sqrt(vx * vx + vy * vy + vz * vz);
BEGIN
  IF len < 1e-15::double precision THEN
    x := 0; y := 0; z := 1;
    RETURN;
  END IF;
  x := vx / len;
  y := vy / len;
  z := vz / len;
END
$$;

-- Exact spherical area of a primal cell. unit: 'm2' (default), 'km2' or 'rads2'.
-- Mirrors cellArea() (Van Oosterom & Strackee solid angle).
CREATE OR REPLACE FUNCTION trihex_cell_area(id bigint, unit text DEFAULT 'm2')
RETURNS double precision
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  b point[];
  v1 record; v2 record; v3 record;
  u1 record; u2 record; u3 record;
  cx double precision; cy double precision; cz double precision;
  num double precision;
  dot12 double precision; dot23 double precision; dot31 double precision;
  den double precision;
  sr double precision;
  m2 double precision;
BEGIN
  IF unit NOT IN ('m2', 'km2', 'rads2') THEN
    RAISE EXCEPTION 'Unsupported area unit "%" (expected m2, km2 or rads2)', unit
      USING ERRCODE = '22023';
  END IF;
  b := trihex_cell_to_boundary(id);
  -- point[i][1] = lat (y), point[i][0] = lng (x)
  SELECT * INTO v1 FROM trihex__geo_to_vec((b[1])[1], (b[1])[0]);
  SELECT * INTO v2 FROM trihex__geo_to_vec((b[2])[1], (b[2])[0]);
  SELECT * INTO v3 FROM trihex__geo_to_vec((b[3])[1], (b[3])[0]);
  SELECT * INTO u1 FROM trihex__normalize(v1.x, v1.y, v1.z);
  SELECT * INTO u2 FROM trihex__normalize(v2.x, v2.y, v2.z);
  SELECT * INTO u3 FROM trihex__normalize(v3.x, v3.y, v3.z);

  cx := u2.y * u3.z - u2.z * u3.y;
  cy := u2.z * u3.x - u2.x * u3.z;
  cz := u2.x * u3.y - u2.y * u3.x;
  num := u1.x * cx + u1.y * cy + u1.z * cz;

  dot12 := u1.x * u2.x + u1.y * u2.y + u1.z * u2.z;
  dot23 := u2.x * u3.x + u2.y * u3.y + u2.z * u3.z;
  dot31 := u3.x * u1.x + u3.y * u1.y + u3.z * u1.z;
  den := 1 + dot12 + dot23 + dot31;

  sr := 2 * abs(atan2(num, den));
  IF unit = 'rads2' THEN
    RETURN sr;
  END IF;
  m2 := sr * trihex__earth_radius_m() * trihex__earth_radius_m();
  IF unit = 'km2' THEN
    RETURN m2 / 1e6::double precision;
  END IF;
  RETURN m2;
END
$$;

-- Internal: great-circle (haversine) distance in meters. Mirrors geodesicDistance().
CREATE OR REPLACE FUNCTION trihex__haversine_m(
  lat_a double precision, lng_a double precision,
  lat_b double precision, lng_b double precision)
RETURNS double precision
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  lat1 double precision := lat_a * trihex__deg2rad();
  lat2 double precision := lat_b * trihex__deg2rad();
  d_lat double precision := (lat_b - lat_a) * trihex__deg2rad();
  d_lng double precision := (lng_b - lng_a) * trihex__deg2rad();
  a double precision;
BEGIN
  a := sin(d_lat / 2) * sin(d_lat / 2)
     + cos(lat1) * cos(lat2) * sin(d_lng / 2) * sin(d_lng / 2);
  RETURN trihex__earth_radius_m()
       * (2 * atan2(sqrt(greatest(0::double precision, a)),
                    sqrt(greatest(0::double precision, 1 - a))));
END
$$;

-- Spherical perimeter of a primal cell. unit: 'm' (default) or 'km'. Mirrors cellPerimeter().
CREATE OR REPLACE FUNCTION trihex_cell_perimeter(id bigint, unit text DEFAULT 'm')
RETURNS double precision
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
DECLARE
  b point[];
  total double precision := 0;
  i integer;
  j integer;
BEGIN
  IF unit NOT IN ('m', 'km') THEN
    RAISE EXCEPTION 'Unsupported length unit "%" (expected m or km)', unit USING ERRCODE = '22023';
  END IF;
  b := trihex_cell_to_boundary(id);
  FOR i IN 1..3 LOOP
    j := (i % 3) + 1;
    total := total + trihex__haversine_m((b[i])[1], (b[i])[0], (b[j])[1], (b[j])[0]);
  END LOOP;
  IF unit = 'km' THEN
    RETURN total / 1000;
  END IF;
  RETURN total;
END
$$;

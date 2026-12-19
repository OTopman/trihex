-- Primal cell as a closed geometry(Polygon, 4326) with [lng, lat] vertex order.
-- Note: cells that cross the antimeridian are returned with raw longitudes
-- (like cellToGeoJSON()); split them with ST_WrapX/ST_Split if needed.
CREATE OR REPLACE FUNCTION trihex_cell_to_geometry(id bigint) RETURNS geometry
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT ST_SetSRID(ST_MakePolygon(ST_MakeLine(pts || pts[1])), 4326)
  FROM (
    SELECT array_agg(ST_MakePoint(p[0], p[1]) ORDER BY ord) AS pts
    FROM unnest(trihex_cell_to_boundary(id)) WITH ORDINALITY AS t(p, ord)
  ) s
$$;

-- Dissolves a set of primal cells into a single geometry(MultiPolygon, 4326).
CREATE OR REPLACE FUNCTION trihex_cells_to_multipolygon(ids bigint[]) RETURNS geometry
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT ST_Multi(ST_Union(ARRAY(
    SELECT trihex_cell_to_geometry(x) FROM unnest(ids) AS x
  )))
$$;

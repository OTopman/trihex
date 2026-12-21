import { GeoJSONPolygonGeometry } from '../geojson';
import { getHexDual, getHexDualBoundary, isDualCellId, isPrimalCellId } from '../hex-dual';
import { crossProduct, dotProduct, geoToVector3D, normalize, vector3DToGeo } from '../icosahedron';
import { cellToBoundary, cellToLatLng } from '../triangle-quadtree';
import { TriHexId, Vector3D } from '../types';
import { validateCellId, validateHomogeneousType } from '../validation';

export interface CellsToConvexHullOptions {
  /** Which cell points to enclose: `'boundaries'` (default, encloses full polygons) or `'centers'`. */
  source?: 'centers' | 'boundaries';
  /** Override representation mode ('triangle' | 'hexDual'); inferred from input IDs by default. */
  mode?: 'triangle' | 'hexDual';
}

interface ProjectedPoint {
  x: number;
  y: number;
  vec: Vector3D;
}

const EPS = 1e-12;

function cross2D(o: ProjectedPoint, a: ProjectedPoint, b: ProjectedPoint): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Computes the spherical convex hull of a set of TriHex cells as an RFC 7946
 * GeoJSON `Polygon` with counter-clockwise exterior ring winding.
 *
 * Uses gnomonic projection onto the tangent plane perpendicular to the mean unit
 * vector (which maps every great-circle arc to a straight line) followed by
 * Andrew's 2D monotone chain in O(n log n) time.
 *
 * @throws {RangeError} If `cells` is empty, has fewer than 3 non-collinear points,
 *   or is not strictly contained within an open hemisphere.
 */
export function cellsToConvexHull(
  cells: TriHexId[],
  options: CellsToConvexHullOptions = {}
): GeoJSONPolygonGeometry {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError('cellsToConvexHull requires a non-empty array of TriHexId values');
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);

  const source = options.source ?? 'boundaries';
  if (source !== 'centers' && source !== 'boundaries') {
    throw new TypeError(`Unsupported hull source "${String(source)}"`);
  }

  const mode = options.mode ?? (isDualCellId(cells[0]) ? 'hexDual' : 'triangle');
  if (mode === 'hexDual' && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === 'triangle' && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }

  // Collect and deduplicate 3D unit vectors (rounded key prevents O(n²) dedup).
  const vectors: Vector3D[] = [];
  const seen = new Set<string>();
  const addVec = (lat: number, lng: number): void => {
    const v = geoToVector3D(lat, lng);
    const key = `${Math.round(v[0] * 1e9)},${Math.round(v[1] * 1e9)},${Math.round(v[2] * 1e9)}`;
    if (!seen.has(key)) {
      seen.add(key);
      vectors.push(v);
    }
  };

  for (const id of cells) {
    if (source === 'centers') {
      const c = mode === 'hexDual' ? getHexDual(id).center : cellToLatLng(id);
      addVec(c.lat, c.lng);
    } else {
      const boundary = mode === 'hexDual' ? getHexDualBoundary(id) : cellToBoundary(id);
      for (const c of boundary) {
        addVec(c.lat, c.lng);
      }
    }
  }

  if (vectors.length < 3) {
    throw new RangeError(
      `cellsToConvexHull requires at least 3 distinct points (received ${vectors.length})`
    );
  }

  // Compute mean unit vector as candidate hemisphere pole.
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const v of vectors) {
    sx += v[0];
    sy += v[1];
    sz += v[2];
  }
  const sLen = Math.hypot(sx, sy, sz);
  if (sLen < EPS) {
    throw new RangeError(
      'cellsToConvexHull requires points strictly contained within an open hemisphere'
    );
  }
  const mean: Vector3D = [sx / sLen, sy / sLen, sz / sLen];

  // Verify every point lies strictly in the open hemisphere dot(v, mean) > 0.
  for (const v of vectors) {
    if (dotProduct(v, mean) <= EPS) {
      throw new RangeError(
        'cellsToConvexHull requires points strictly contained within an open hemisphere'
      );
    }
  }

  // Orthonormal tangent basis (e1, e2, mean) is right-handed when viewed from outside
  // the sphere, so 2D CCW maps to positive signed spherical excess (RFC 7946 exterior ring).
  const ref: Vector3D = Math.abs(mean[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = normalize(crossProduct(ref, mean));
  const e2 = crossProduct(mean, e1);

  const projected: ProjectedPoint[] = vectors.map((v) => {
    const z = dotProduct(v, mean);
    return {
      x: dotProduct(v, e1) / z,
      y: dotProduct(v, e2) / z,
      vec: v,
    };
  });

  projected.sort((a, b) => a.x - b.x || a.y - b.y);

  const lower: ProjectedPoint[] = [];
  for (const p of projected) {
    while (
      lower.length >= 2 &&
      cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= EPS
    ) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: ProjectedPoint[] = [];
  for (let i = projected.length - 1; i >= 0; i--) {
    const p = projected[i];
    while (
      upper.length >= 2 &&
      cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= EPS
    ) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);

  if (hull.length < 3) {
    throw new RangeError('cellsToConvexHull points are collinear; polygon hull is degenerate');
  }

  const ring: [number, number][] = hull.map((p) => {
    const g = vector3DToGeo(p.vec);
    return [g.lng, g.lat];
  });
  ring.push([ring[0][0], ring[0][1]]);

  return {
    type: 'Polygon',
    coordinates: [ring],
  };
}

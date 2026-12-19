/**
 * Internal spherical-geometry helpers shared by spatial-union and bounds.
 * Not part of the public API (intentionally not re-exported from index.ts).
 */
import { crossProduct, dotProduct, geoToVector3D, normalize, vector3DToGeo } from './icosahedron';
import { GeoCoord, Vector3D } from './types';

/**
 * Computes the signed solid angle (spherical excess) of a closed spherical ring.
 * Counter-clockwise exterior rings produce positive excess.
 * Clockwise interior hole rings produce negative excess.
 */
export function getRingSignedExcess(ring: GeoCoord[]): number {
  const n = ring.length - 1;
  if (n < 3) return 0;

  const vectors: Vector3D[] = [];
  let cx = 0;
  let cy = 0;
  let cz = 0;

  for (let i = 0; i < n; i++) {
    const v = geoToVector3D(ring[i].lat, ring[i].lng);
    vectors.push(v);
    cx += v[0];
    cy += v[1];
    cz += v[2];
  }

  const norm = Math.hypot(cx, cy, cz);
  if (norm < 1e-12) return 0;
  const centroid: Vector3D = [cx / norm, cy / norm, cz / norm];

  let totalExcess = 0;
  for (let i = 0; i < n; i++) {
    const v1 = vectors[i];
    const v2 = vectors[(i + 1) % n];

    const cross: Vector3D = [
      v1[1] * v2[2] - v1[2] * v2[1],
      v1[2] * v2[0] - v1[0] * v2[2],
      v1[0] * v2[1] - v1[1] * v2[0],
    ];

    const num = centroid[0] * cross[0] + centroid[1] * cross[1] + centroid[2] * cross[2];
    const dot12 = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const dotC1 = centroid[0] * v1[0] + centroid[1] * v1[1] + centroid[2] * v1[2];
    const dotC2 = centroid[0] * v2[0] + centroid[1] * v2[1] + centroid[2] * v2[2];
    const den = 1 + dot12 + dotC1 + dotC2;

    totalExcess += 2 * Math.atan2(num, den);
  }

  return totalExcess;
}

/**
 * Tests whether a point lies inside a spherical ring using 3D spherical winding angle.
 */
export function isPointInSphericalRing(point: GeoCoord, ring: GeoCoord[]): boolean {
  return isVectorInSphericalRing(geoToVector3D(point.lat, point.lng), ring);
}

/**
 * Tests whether a unit vector lies inside a closed spherical ring using the 3D winding angle.
 */
export function isVectorInSphericalRing(P: Vector3D, ring: GeoCoord[]): boolean {
  let totalAngle = 0;
  const n = ring.length - 1;

  for (let i = 0; i < n; i++) {
    const A = geoToVector3D(ring[i].lat, ring[i].lng);
    const B = geoToVector3D(ring[i + 1].lat, ring[i + 1].lng);

    const crossX = A[1] * B[2] - A[2] * B[1];
    const crossY = A[2] * B[0] - A[0] * B[2];
    const crossZ = A[0] * B[1] - A[1] * B[0];

    const crossDotP = P[0] * crossX + P[1] * crossY + P[2] * crossZ;
    const dotAB = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
    const dotAP = A[0] * P[0] + A[1] * P[1] + A[2] * P[2];
    const dotBP = B[0] * P[0] + B[1] * P[1] + B[2] * P[2];

    totalAngle += Math.atan2(crossDotP, dotAB - dotAP * dotBP);
  }

  return Math.abs(totalAngle) > Math.PI;
}

/**
 * Computes an interior test point strictly inside a hole ring by nudging inward
 * perpendicular to the first edge towards the hole interior.
 */
export function getHoleTestPoint(holeRing: GeoCoord[]): GeoCoord {
  const A = geoToVector3D(holeRing[0].lat, holeRing[0].lng);
  const B = geoToVector3D(holeRing[1].lat, holeRing[1].lng);
  const M = normalize([A[0] + B[0], A[1] + B[1], A[2] + B[2]]);
  const T: Vector3D = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];

  // CW loop has interior to its right. Normal pointing right on tangent plane: T × M
  const inward = normalize(crossProduct(T, M));
  const testPt3D = normalize([
    M[0] + 0.0001 * inward[0],
    M[1] + 0.0001 * inward[1],
    M[2] + 0.0001 * inward[2],
  ]);

  return vector3DToGeo(testPt3D);
}

/**
 * Computes turn angle on the sphere's tangent plane at vertex V between incoming vector (prev -> V)
 * and candidate outgoing vector (V -> cand).
 * Smaller (more negative) angle represents a sharper right turn.
 */
export function getTurnAngle(prev: GeoCoord, curr: GeoCoord, cand: GeoCoord): number {
  const V = geoToVector3D(curr.lat, curr.lng);
  const P = geoToVector3D(prev.lat, prev.lng);
  const C = geoToVector3D(cand.lat, cand.lng);

  const tIn: Vector3D = [V[0] - P[0], V[1] - P[1], V[2] - P[2]];
  const tOut: Vector3D = [C[0] - V[0], C[1] - V[1], C[2] - V[2]];

  const u = normalize([
    tIn[0] - dotProduct(tIn, V) * V[0],
    tIn[1] - dotProduct(tIn, V) * V[1],
    tIn[2] - dotProduct(tIn, V) * V[2],
  ]);

  const w = normalize([
    tOut[0] - dotProduct(tOut, V) * V[0],
    tOut[1] - dotProduct(tOut, V) * V[1],
    tOut[2] - dotProduct(tOut, V) * V[2],
  ]);

  const uPerp = crossProduct(V, u);
  const x = dotProduct(w, u);
  const y = dotProduct(w, uPerp);

  return Math.atan2(y, x);
}

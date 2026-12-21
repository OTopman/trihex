import { FACE_NORMALS, ICOSAHEDRON_FACES, ICOSAHEDRON_VERTICES } from './constants';
import { FaceCoord, GeoCoord, Vector3D } from './types';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_METERS = 6371008.8;

// Precomputed flat face tables (20 constant icosahedron faces) — eliminates per-call
// edge/Gram-matrix recomputation while keeping bit-exact IEEE 754 division by F_DENOM.
const F_NX = new Float64Array(20);
const F_NY = new Float64Array(20);
const F_NZ = new Float64Array(20);
const F_V0X = new Float64Array(20);
const F_V0Y = new Float64Array(20);
const F_V0Z = new Float64Array(20);
const F_V1X = new Float64Array(20);
const F_V1Y = new Float64Array(20);
const F_V1Z = new Float64Array(20);
const F_V2X = new Float64Array(20);
const F_V2Y = new Float64Array(20);
const F_V2Z = new Float64Array(20);
const F_E1X = new Float64Array(20);
const F_E1Y = new Float64Array(20);
const F_E1Z = new Float64Array(20);
const F_E2X = new Float64Array(20);
const F_E2Y = new Float64Array(20);
const F_E2Z = new Float64Array(20);
const F_D = new Float64Array(20);
const F_D00 = new Float64Array(20);
const F_D01 = new Float64Array(20);
const F_D11 = new Float64Array(20);
const F_DENOM = new Float64Array(20);

for (let f = 0; f < 20; f++) {
  const n = FACE_NORMALS[f];
  const [i0, i1, i2] = ICOSAHEDRON_FACES[f];
  const v0 = ICOSAHEDRON_VERTICES[i0];
  const v1 = ICOSAHEDRON_VERTICES[i1];
  const v2 = ICOSAHEDRON_VERTICES[i2];

  F_NX[f] = n[0];
  F_NY[f] = n[1];
  F_NZ[f] = n[2];
  F_V0X[f] = v0[0];
  F_V0Y[f] = v0[1];
  F_V0Z[f] = v0[2];
  F_V1X[f] = v1[0];
  F_V1Y[f] = v1[1];
  F_V1Z[f] = v1[2];
  F_V2X[f] = v2[0];
  F_V2Y[f] = v2[1];
  F_V2Z[f] = v2[2];

  const e1x = v1[0] - v0[0];
  const e1y = v1[1] - v0[1];
  const e1z = v1[2] - v0[2];
  const e2x = v2[0] - v0[0];
  const e2y = v2[1] - v0[1];
  const e2z = v2[2] - v0[2];

  F_E1X[f] = e1x;
  F_E1Y[f] = e1y;
  F_E1Z[f] = e1z;
  F_E2X[f] = e2x;
  F_E2Y[f] = e2y;
  F_E2Z[f] = e2z;

  F_D[f] = v0[0] * n[0] + v0[1] * n[1] + v0[2] * n[2];
  const d00 = e1x * e1x + e1y * e1y + e1z * e1z;
  const d01 = e1x * e2x + e1y * e2y + e1z * e2z;
  const d11 = e2x * e2x + e2y * e2y + e2z * e2z;
  F_D00[f] = d00;
  F_D01[f] = d01;
  F_D11[f] = d11;
  F_DENOM[f] = d00 * d11 - d01 * d01;
}

/**
 * Convert Latitude and Longitude in degrees (WGS84) to 3D Cartesian coordinates on unit sphere
 */
export function geoToVector3D(lat: number, lng: number): Vector3D {
  const phi = lat * DEG2RAD;
  const lambda = lng * DEG2RAD;
  const cosPhi = Math.cos(phi);

  return [cosPhi * Math.cos(lambda), cosPhi * Math.sin(lambda), Math.sin(phi)];
}

/**
 * Convert 3D Cartesian unit vector to Latitude and Longitude in degrees
 */
export function vector3DToGeo(v: Vector3D): GeoCoord {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-15) {
    return { lat: 0, lng: 0 };
  }
  const x = v[0] / len;
  const y = v[1] / len;
  const z = Math.max(-1, Math.min(1, v[2] / len));

  const lat = Math.asin(z) * RAD2DEG;
  const lng = Math.atan2(y, x) * RAD2DEG;

  return { lat, lng };
}

/**
 * Compute dot product of two 3D vectors
 */
export function dotProduct(a: Vector3D, b: Vector3D): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Compute cross product of two 3D vectors
 */
export function crossProduct(a: Vector3D, b: Vector3D): Vector3D {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Normalize a 3D vector to unit length
 */
export function normalize(v: Vector3D): Vector3D {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-15) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Spherical linear interpolation (Slerp) between two unit vectors
 */
export function slerp(v0: Vector3D, v1: Vector3D, t: number): Vector3D {
  let dot = dotProduct(v0, v1);
  dot = Math.max(-1, Math.min(1, dot));

  if (dot > 0.999995) {
    // Vectors are almost parallel; linear interpolation is numerically stable
    return normalize([
      v0[0] + t * (v1[0] - v0[0]),
      v0[1] + t * (v1[1] - v0[1]),
      v0[2] + t * (v1[2] - v0[2]),
    ]);
  }

  const theta0 = Math.acos(dot);
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);

  const s0 = Math.cos(theta) - dot * (sinTheta / sinTheta0);
  const s1 = sinTheta / sinTheta0;

  return [s0 * v0[0] + s1 * v1[0], s0 * v0[1] + s1 * v1[1], s0 * v0[2] + s1 * v1[2]];
}

/**
 * Calculate great-circle geodesic distance in meters between two GeoCoords (Haversine formula)
 */
export function geodesicDistance(coordA: GeoCoord, coordB: GeoCoord): number {
  const lat1 = coordA.lat * DEG2RAD;
  const lat2 = coordB.lat * DEG2RAD;
  const dLat = (coordB.lat - coordA.lat) * DEG2RAD;
  const dLng = (coordB.lng - coordA.lng) * DEG2RAD;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(Math.max(0, a)), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_METERS * c;
}

/** Reusable 6-slot scratch buffer for zero-alloc internal geo -> face projection: [face, u, v, vx, vy, vz] */
export const PROJ_SCRATCH = new Float64Array(6);

/**
 * Zero-allocation internal projection of (lat, lng) into PROJ_SCRATCH = [face, u, v, vx, vy, vz].
 * Uses the exact spherical face-cone bound (min dot(P, N_f) = 0.79465447 on a regular icosahedron)
 * to cull ~18 of 20 faces while preserving deterministic ascending f = 0..19 seam tie-breaking.
 */
export function projectGeoToFaceScratch(lat: number, lng: number): void {
  const phi = lat * DEG2RAD;
  const lambda = lng * DEG2RAD;
  const cosPhi = Math.cos(phi);
  const vx = cosPhi * Math.cos(lambda);
  const vy = cosPhi * Math.sin(lambda);
  const vz = Math.sin(phi);
  PROJ_SCRATCH[3] = vx;
  PROJ_SCRATCH[4] = vy;
  PROJ_SCRATCH[5] = vz;

  // Fast exact pass: any point inside or within 1e-9 of face f satisfies dot(P, N_f) >= 0.79465447.
  for (let f = 0; f < 20; f++) {
    const pDotN = vx * F_NX[f] + vy * F_NY[f] + vz * F_NZ[f];
    if (pDotN < 0.794) continue;

    const denom = F_DENOM[f];
    const scale = F_D[f] / pDotN;
    const qpx = vx * scale - F_V0X[f];
    const qpy = vy * scale - F_V0Y[f];
    const qpz = vz * scale - F_V0Z[f];

    const d20 = qpx * F_E1X[f] + qpy * F_E1Y[f] + qpz * F_E1Z[f];
    const d21 = qpx * F_E2X[f] + qpy * F_E2Y[f] + qpz * F_E2Z[f];

    const d01 = F_D01[f];
    const u = (F_D11[f] * d20 - d01 * d21) / denom;
    const v = (F_D00[f] * d21 - d01 * d20) / denom;
    const w = 1 - u - v;

    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) {
      let clampedU = u < 0 ? 0 : u > 1 ? 1 : u;
      let clampedV = v < 0 ? 0 : v > 1 ? 1 : v;
      if (clampedU + clampedV > 1) {
        const sum = clampedU + clampedV;
        clampedU /= sum;
        clampedV /= sum;
      }
      PROJ_SCRATCH[0] = f;
      PROJ_SCRATCH[1] = clampedU;
      PROJ_SCRATCH[2] = clampedV;
      return;
    }
  }

  // Defensive fallback (unreachable on unit sphere, guarantees identical behavior for extreme rounding)
  const fallback = projectToFace([vx, vy, vz]);
  PROJ_SCRATCH[0] = fallback.face;
  PROJ_SCRATCH[1] = fallback.u;
  PROJ_SCRATCH[2] = fallback.v;
}

/**
 * Project a 3D unit vector onto the icosahedron face it lies within.
 * Returns face index (0-19) and normalized barycentric coordinates (u, v)
 * where u >= 0, v >= 0, and u + v <= 1.
 */
export function projectToFace(vec: Vector3D): FaceCoord {
  const vx = vec[0];
  const vy = vec[1];
  const vz = vec[2];

  // Fast exact pass using icosahedron face-cone bound (min dot = 0.79465447)
  for (let f = 0; f < 20; f++) {
    const pDotN = vx * F_NX[f] + vy * F_NY[f] + vz * F_NZ[f];
    if (pDotN < 0.794) continue;

    const denom = F_DENOM[f];
    const scale = F_D[f] / pDotN;
    const qpx = vx * scale - F_V0X[f];
    const qpy = vy * scale - F_V0Y[f];
    const qpz = vz * scale - F_V0Z[f];

    const d20 = qpx * F_E1X[f] + qpy * F_E1Y[f] + qpz * F_E1Z[f];
    const d21 = qpx * F_E2X[f] + qpy * F_E2Y[f] + qpz * F_E2Z[f];

    const d01 = F_D01[f];
    const u = (F_D11[f] * d20 - d01 * d21) / denom;
    const v = (F_D00[f] * d21 - d01 * d20) / denom;
    const w = 1 - u - v;

    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) {
      let clampedU = u < 0 ? 0 : u > 1 ? 1 : u;
      let clampedV = v < 0 ? 0 : v > 1 ? 1 : v;
      if (clampedU + clampedV > 1) {
        const sum = clampedU + clampedV;
        clampedU /= sum;
        clampedV /= sum;
      }
      return { face: f, u: clampedU, v: clampedV };
    }
  }

  let bestFace = 0;
  let bestMinBary = -Infinity;
  let bestU = 0;
  let bestV = 0;

  for (let f = 0; f < 20; f++) {
    const pDotN = vx * F_NX[f] + vy * F_NY[f] + vz * F_NZ[f];
    if (pDotN <= 0.05) {
      continue;
    }

    const denom = F_DENOM[f];
    if (Math.abs(denom) < 1e-12) continue;

    const scale = F_D[f] / pDotN;
    const qpx = vx * scale - F_V0X[f];
    const qpy = vy * scale - F_V0Y[f];
    const qpz = vz * scale - F_V0Z[f];

    const d20 = qpx * F_E1X[f] + qpy * F_E1Y[f] + qpz * F_E1Z[f];
    const d21 = qpx * F_E2X[f] + qpy * F_E2Y[f] + qpz * F_E2Z[f];

    const d01 = F_D01[f];
    const u = (F_D11[f] * d20 - d01 * d21) / denom;
    const v = (F_D00[f] * d21 - d01 * d20) / denom;
    const w = 1 - u - v;

    const minBary = Math.min(u, v, w);

    if (minBary >= -1e-9) {
      let clampedU = Math.max(0, Math.min(1, u));
      let clampedV = Math.max(0, Math.min(1, v));
      if (clampedU + clampedV > 1) {
        const sum = clampedU + clampedV;
        clampedU /= sum;
        clampedV /= sum;
      }
      return {
        face: f,
        u: clampedU,
        v: clampedV,
      };
    }

    if (minBary > bestMinBary) {
      bestMinBary = minBary;
      bestFace = f;
      bestU = Math.max(0, Math.min(1, u));
      bestV = Math.max(0, Math.min(1, v));
    }
  }

  // Ensure u + v <= 1 for safety
  if (bestU + bestV > 1) {
    const sum = bestU + bestV;
    bestU /= sum;
    bestV /= sum;
  }

  return { face: bestFace, u: bestU, v: bestV };
}

/**
 * Inverse project from face and barycentric coordinates (u, v) back to unit sphere (lat, lng)
 */
export function inverseProjectFromFace(face: number, u: number, v: number): GeoCoord {
  const w = 1 - u - v;

  const qx = w * F_V0X[face] + u * F_V1X[face] + v * F_V2X[face];
  const qy = w * F_V0Y[face] + u * F_V1Y[face] + v * F_V2Y[face];
  const qz = w * F_V0Z[face] + u * F_V1Z[face] + v * F_V2Z[face];

  const len = Math.hypot(qx, qy, qz);
  if (len < 1e-15) {
    return { lat: 0, lng: 0 };
  }
  const x = qx / len;
  const y = qy / len;
  const z = Math.max(-1, Math.min(1, qz / len));

  return { lat: Math.asin(z) * RAD2DEG, lng: Math.atan2(y, x) * RAD2DEG };
}

/**
 * Convert face and barycentric coordinates directly into a caller-supplied Float64Array
 * at index `offset` (zero heap allocation).
 */
export function faceBarycentricToXYZInto(
  face: number,
  u: number,
  v: number,
  out: Float64Array,
  offset: number
): void {
  const w = 1 - u - v;
  const qx = w * F_V0X[face] + u * F_V1X[face] + v * F_V2X[face];
  const qy = w * F_V0Y[face] + u * F_V1Y[face] + v * F_V2Y[face];
  const qz = w * F_V0Z[face] + u * F_V1Z[face] + v * F_V2Z[face];
  const len = Math.hypot(qx, qy, qz);
  if (len < 1e-15) {
    out[offset] = 0;
    out[offset + 1] = 0;
    out[offset + 2] = 1;
    return;
  }
  out[offset] = qx / len;
  out[offset + 1] = qy / len;
  out[offset + 2] = qz / len;
}

/**
 * Inverse project directly into a caller-supplied Float64Array [lat, lng] at `offset` (zero allocation).
 */
export function inverseProjectFromFaceInto(
  face: number,
  u: number,
  v: number,
  out: Float64Array,
  offset: number
): void {
  const w = 1 - u - v;
  const qx = w * F_V0X[face] + u * F_V1X[face] + v * F_V2X[face];
  const qy = w * F_V0Y[face] + u * F_V1Y[face] + v * F_V2Y[face];
  const qz = w * F_V0Z[face] + u * F_V1Z[face] + v * F_V2Z[face];
  const len = Math.hypot(qx, qy, qz);
  if (len < 1e-15) {
    out[offset] = 0;
    out[offset + 1] = 0;
    return;
  }
  const x = qx / len;
  const y = qy / len;
  const z = Math.max(-1, Math.min(1, qz / len));
  out[offset] = Math.asin(z) * RAD2DEG;
  out[offset + 1] = Math.atan2(y, x) * RAD2DEG;
}

/**
 * Convert face and barycentric coordinates directly to 3D Cartesian unit vector on sphere
 */
export function faceBarycentricToVector3D(face: number, u: number, v: number): Vector3D {
  const w = 1 - u - v;
  const qx = w * F_V0X[face] + u * F_V1X[face] + v * F_V2X[face];
  const qy = w * F_V0Y[face] + u * F_V1Y[face] + v * F_V2Y[face];
  const qz = w * F_V0Z[face] + u * F_V1Z[face] + v * F_V2Z[face];
  const len = Math.hypot(qx, qy, qz);
  if (len < 1e-15) return [0, 0, 1];
  return [qx / len, qy / len, qz / len];
}

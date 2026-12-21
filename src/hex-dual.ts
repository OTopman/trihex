import { FACE_EDGE_NEIGHBORS, ICOSAHEDRON_FACES, VERTEX_FACES } from './constants';
import {
  dotProduct,
  faceBarycentricToVector3D,
  faceBarycentricToXYZInto,
  geoToVector3D,
  inverseProjectFromFace,
  PROJ_SCRATCH,
  projectGeoToFaceScratch,
  vector3DToGeo,
} from './icosahedron';
import {
  barycentricToMorton,
  mortonToCorners,
  packTriHexId,
  unpackTriHexId,
} from './triangle-quadtree';
import { BIT_LAYOUT, GeoCoord, HexDual, TriHexId, Vector3D } from './types';
import {
  DUAL_PREFIX,
  validateCellId,
  validateCoordinates,
  validateRadius,
  validateResolution,
} from './validation';

const LOW32_MASK = 0xffffffffn;
const RAD2DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;

// Module-level reusable scratch buffers for zero-alloc interior dual boundary & latLngToDualCell.
// Safe in single-threaded JS: filled and consumed synchronously with no re-entrant callbacks.
const _vBuf = new Float64Array(21); // 7 * 3D unit vertices
const _ccBuf = new Float64Array(18); // 6 * 3D unit circumcenters
const _angBuf = new Float64Array(6); // 6 cyclic angles around center

function computeCircumcenterInto(
  vBuf: Float64Array,
  iA: number,
  iB: number,
  iC: number,
  out: Float64Array,
  outIdx: number
): void {
  const ax = vBuf[iA];
  const ay = vBuf[iA + 1];
  const az = vBuf[iA + 2];
  const e1x = vBuf[iB] - ax;
  const e1y = vBuf[iB + 1] - ay;
  const e1z = vBuf[iB + 2] - az;
  const e2x = vBuf[iC] - ax;
  const e2y = vBuf[iC + 1] - ay;
  const e2z = vBuf[iC + 2] - az;

  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-15) {
    out[outIdx] = ax;
    out[outIdx + 1] = ay;
    out[outIdx + 2] = az;
    return;
  }
  nx /= len;
  ny /= len;
  nz /= len;
  if (nx * ax + ny * ay + nz * az < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  out[outIdx] = nx;
  out[outIdx + 1] = ny;
  out[outIdx + 2] = nz;
}

export { cellDisk, getCellNeighbors, MAX_CELL_RING_RADIUS } from './adjacency';
export const MAX_HEX_RING_RADIUS = 15;

const I_SHIFT = 26n;
const J_SHIFT = 10n;
const COORD_MASK = 0xffffn;

/**
 * Packs a canonical vertex (face, resolution, I, J) into a 63-bit sign-safe dual cell ID.
 */
export function packDualCellId(face: number, resolution: number, I: number, J: number): TriHexId {
  return (
    DUAL_PREFIX[face * 16 + resolution] |
    (BigInt(I & 0xffff) << I_SHIFT) |
    BigInt((J & 0xffff) << 10)
  );
}

/**
 * Returns true if the given TriHexId represents a dual Voronoi cell.
 */
export function isDualCellId(id: TriHexId): boolean {
  return ((id >> 53n) & 1n) === 1n;
}

/**
 * Returns true if the given TriHexId represents a primal triangular cell.
 */
export function isPrimalCellId(id: TriHexId): boolean {
  return !isDualCellId(id);
}

/**
 * Decodes a dual Voronoi cell ID into its canonical components.
 */
export function unpackDualCellId(id: TriHexId): {
  face: number;
  resolution: number;
  I: number;
  J: number;
} {
  return {
    face: Number((id >> BIT_LAYOUT.FACE_SHIFT) & 0x1fn),
    resolution: Number((id >> BIT_LAYOUT.RES_SHIFT) & 0x0fn),
    I: Number((id >> I_SHIFT) & COORD_MASK),
    J: Number((id >> J_SHIFT) & COORD_MASK),
  };
}

/**
 * Maps any vertex coordinate (face, I, J) across seams to its unique canonical representation.
 */
export function getCanonicalVertex(
  face: number,
  resolution: number,
  I: number,
  J: number
): { face: number; I: number; J: number; isCorner: boolean } {
  const N = 1 << resolution;

  // 1. Corner vertices (12 icosahedron corners)
  if (I === 0 && J === 0) {
    const icoV = ICOSAHEDRON_FACES[face][0];
    const meetingFaces = VERTEX_FACES[icoV];
    const canFace = Math.min(...meetingFaces);
    const [v0, v1] = ICOSAHEDRON_FACES[canFace];
    let canI = 0;
    let canJ = 0;
    if (v0 === icoV) {
      canI = 0;
      canJ = 0;
    } else if (v1 === icoV) {
      canI = N;
      canJ = 0;
    } else {
      canI = 0;
      canJ = N;
    }
    return { face: canFace, I: canI, J: canJ, isCorner: true };
  }
  if (I === N && J === 0) {
    const icoV = ICOSAHEDRON_FACES[face][1];
    const meetingFaces = VERTEX_FACES[icoV];
    const canFace = Math.min(...meetingFaces);
    const [v0, v1] = ICOSAHEDRON_FACES[canFace];
    let canI = 0;
    let canJ = 0;
    if (v0 === icoV) {
      canI = 0;
      canJ = 0;
    } else if (v1 === icoV) {
      canI = N;
      canJ = 0;
    } else {
      canI = 0;
      canJ = N;
    }
    return { face: canFace, I: canI, J: canJ, isCorner: true };
  }
  if (I === 0 && J === N) {
    const icoV = ICOSAHEDRON_FACES[face][2];
    const meetingFaces = VERTEX_FACES[icoV];
    const canFace = Math.min(...meetingFaces);
    const [v0, v1] = ICOSAHEDRON_FACES[canFace];
    let canI = 0;
    let canJ = 0;
    if (v0 === icoV) {
      canI = 0;
      canJ = 0;
    } else if (v1 === icoV) {
      canI = N;
      canJ = 0;
    } else {
      canI = 0;
      canJ = N;
    }
    return { face: canFace, I: canI, J: canJ, isCorner: true };
  }

  // 2. Edge vertices (shared between 2 faces)
  if (J === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][0];
    if (nF < face) {
      const s = N - I;
      let targetI = 0;
      let targetJ = 0;
      if (nE === 0) {
        targetI = s;
        targetJ = 0;
      } else if (nE === 1) {
        targetI = N - s;
        targetJ = s;
      } else {
        targetI = 0;
        targetJ = N - s;
      }
      return { face: nF, I: targetI, J: targetJ, isCorner: false };
    }
  } else if (I + J === N) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][1];
    if (nF < face) {
      const s = N - J;
      let targetI = 0;
      let targetJ = 0;
      if (nE === 0) {
        targetI = s;
        targetJ = 0;
      } else if (nE === 1) {
        targetI = N - s;
        targetJ = s;
      } else {
        targetI = 0;
        targetJ = N - s;
      }
      return { face: nF, I: targetI, J: targetJ, isCorner: false };
    }
  } else if (I === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][2];
    if (nF < face) {
      const s = J;
      let targetI = 0;
      let targetJ = 0;
      if (nE === 0) {
        targetI = s;
        targetJ = 0;
      } else if (nE === 1) {
        targetI = N - s;
        targetJ = s;
      } else {
        targetI = 0;
        targetJ = N - s;
      }
      return { face: nF, I: targetI, J: targetJ, isCorner: false };
    }
  }

  // 3. Interior vertex
  return { face, I, J, isCorner: false };
}

/**
 * Returns all canonical dual cell IDs at the given resolution.
 * Total count is exactly 10 * 4^R + 2 (Euler characteristic).
 */
export function getResolutionDualCells(resolution: number): TriHexId[] {
  const N = 1 << resolution;
  const cells: TriHexId[] = [];
  const seen = new Set<string>();

  for (let f = 0; f < 20; f++) {
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N - i; j++) {
        const can = getCanonicalVertex(f, resolution, i, j);
        const key = `${can.face}:${can.I}:${can.J}`;
        if (!seen.has(key)) {
          seen.add(key);
          cells.push(packDualCellId(can.face, resolution, can.I, can.J));
        }
      }
    }
  }

  return cells;
}

/**
 * Computes the exact spherical circumcenter of a spherical triangle defined by three 3D unit vectors.
 */
function sphericalCircumcenter(vA: Vector3D, vB: Vector3D, vC: Vector3D): Vector3D {
  const e1: Vector3D = [vB[0] - vA[0], vB[1] - vA[1], vB[2] - vA[2]];
  const e2: Vector3D = [vC[0] - vA[0], vC[1] - vA[1], vC[2] - vA[2]];

  const cross: Vector3D = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ];

  const len = Math.hypot(cross[0], cross[1], cross[2]);
  if (len < 1e-15) {
    return [vA[0], vA[1], vA[2]];
  }

  let cc: Vector3D = [cross[0] / len, cross[1] / len, cross[2] / len];
  if (dotProduct(cc, vA) < 0) {
    cc = [-cc[0], -cc[1], -cc[2]];
  }
  return cc;
}

function vKey(v: Vector3D): string {
  return `${v[0].toFixed(8)},${v[1].toFixed(8)},${v[2].toFixed(8)}`;
}

/**
 * Returns the triangles on face f that touch local integer vertex (I, J).
 */
function getFaceTrianglesTouching(N: number, I: number, J: number): { u: number; v: number }[] {
  const tris: { u: number; v: number }[] = [];
  if (I >= 0 && J >= 0 && I + J < N) tris.push({ u: (I + 1 / 3) / N, v: (J + 1 / 3) / N });
  if (I - 1 >= 0 && J >= 0 && I - 1 + J < N)
    tris.push({ u: (I - 1 + 1 / 3) / N, v: (J + 1 / 3) / N });
  if (I >= 0 && J - 1 >= 0 && I + J - 1 < N)
    tris.push({ u: (I + 1 / 3) / N, v: (J - 1 + 1 / 3) / N });
  if (I - 1 >= 0 && J >= 0 && I - 1 + J < N - 1)
    tris.push({ u: (I - 1 + 2 / 3) / N, v: (J + 2 / 3) / N });
  if (I - 1 >= 0 && J - 1 >= 0 && I - 1 + J - 1 < N - 1)
    tris.push({ u: (I - 1 + 2 / 3) / N, v: (J - 1 + 2 / 3) / N });
  if (I >= 0 && J - 1 >= 0 && I + J - 1 < N - 1)
    tris.push({ u: (I + 2 / 3) / N, v: (J - 1 + 2 / 3) / N });
  return tris;
}

/**
 * Collects all spherical circumcenters of primal triangles meeting at vertex (I, J) on face.
 */
function getCircumcentersForVertex(
  face: number,
  resolution: number,
  I: number,
  J: number
): Vector3D[] {
  const N = 1 << resolution;
  const invN = 1 / N;

  // Fast interior path: strictly inside one face (no seam, no pentagon, no Set, no Morton).
  // Compute the 7 surrounding unit vertex vectors once and take 6 direct circumcenters.
  if (I > 0 && J > 0 && I + J < N) {
    const p0 = faceBarycentricToVector3D(face, I * invN, J * invN);
    const p1 = faceBarycentricToVector3D(face, (I + 1) * invN, J * invN);
    const p2 = faceBarycentricToVector3D(face, I * invN, (J + 1) * invN);
    const p3 = faceBarycentricToVector3D(face, (I - 1) * invN, (J + 1) * invN);
    const p4 = faceBarycentricToVector3D(face, (I - 1) * invN, J * invN);
    const p5 = faceBarycentricToVector3D(face, I * invN, (J - 1) * invN);
    const p6 = faceBarycentricToVector3D(face, (I + 1) * invN, (J - 1) * invN);
    return [
      sphericalCircumcenter(p0, p1, p2),
      sphericalCircumcenter(p0, p2, p3),
      sphericalCircumcenter(p0, p3, p4),
      sphericalCircumcenter(p0, p4, p5),
      sphericalCircumcenter(p0, p5, p6),
      sphericalCircumcenter(p0, p6, p1),
    ];
  }

  const isC0 = I === 0 && J === 0;
  const isC1 = I === N && J === 0;
  const isC2 = I === 0 && J === N;

  const circumcenters: Vector3D[] = [];
  const seen = new Set<string>();

  const addCircumcenter = (f: number, u: number, v: number) => {
    const { morton } = barycentricToMorton(u, v, resolution);
    const corners = mortonToCorners(morton, resolution);
    const v3D = corners.map(([cu, cv]) => {
      const geo = inverseProjectFromFace(f, cu, cv);
      return geoToVector3D(geo.lat, geo.lng);
    }) as [Vector3D, Vector3D, Vector3D];
    const cc = sphericalCircumcenter(v3D[0], v3D[1], v3D[2]);
    const key = vKey(cc);
    if (!seen.has(key)) {
      seen.add(key);
      circumcenters.push(cc);
    }
  };

  if (isC0 || isC1 || isC2) {
    const icoV = isC0
      ? ICOSAHEDRON_FACES[face][0]
      : isC1
        ? ICOSAHEDRON_FACES[face][1]
        : ICOSAHEDRON_FACES[face][2];
    const meetingFaces = VERTEX_FACES[icoV];
    for (const f of meetingFaces) {
      const [v0, v1] = ICOSAHEDRON_FACES[f];
      let u = 0;
      let v = 0;
      if (v0 === icoV) {
        u = 1 / (3 * N);
        v = 1 / (3 * N);
      } else if (v1 === icoV) {
        u = 1 - 2 / (3 * N);
        v = 1 / (3 * N);
      } else {
        u = 1 / (3 * N);
        v = 1 - 2 / (3 * N);
      }
      addCircumcenter(f, u, v);
    }
    return circumcenters;
  }

  for (const t of getFaceTrianglesTouching(N, I, J)) {
    addCircumcenter(face, t.u, t.v);
  }

  if (J === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][0];
    const s = N - I;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addCircumcenter(nF, t.u, t.v);
    }
  } else if (I + J === N) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][1];
    const s = N - J;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addCircumcenter(nF, t.u, t.v);
    }
  } else if (I === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][2];
    const s = J;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addCircumcenter(nF, t.u, t.v);
    }
  }

  return circumcenters;
}

/**
 * Returns neighbor vertices connected by primal edges to (face, I, J).
 */
function getNeighborVertices(
  face: number,
  resolution: number,
  I: number,
  J: number
): { face: number; I: number; J: number }[] {
  const N = 1 << resolution;
  const isC0 = I === 0 && J === 0;
  const isC1 = I === N && J === 0;
  const isC2 = I === 0 && J === N;

  if (isC0 || isC1 || isC2) {
    const icoV = isC0
      ? ICOSAHEDRON_FACES[face][0]
      : isC1
        ? ICOSAHEDRON_FACES[face][1]
        : ICOSAHEDRON_FACES[face][2];
    const meetingFaces = VERTEX_FACES[icoV];
    const neighbors: { face: number; I: number; J: number }[] = [];
    for (const f of meetingFaces) {
      const [v0, v1] = ICOSAHEDRON_FACES[f];
      if (v0 === icoV) {
        neighbors.push(getCanonicalVertex(f, resolution, 1, 0));
      } else if (v1 === icoV) {
        neighbors.push(getCanonicalVertex(f, resolution, N - 1, 1));
      } else {
        neighbors.push(getCanonicalVertex(f, resolution, 0, N - 1));
      }
    }
    return neighbors;
  }

  const isEdge0 = J === 0;
  const isEdge1 = I + J === N;
  const isEdge2 = I === 0;

  if (isEdge0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][0];
    const s = N - I;
    const neighbors: { face: number; I: number; J: number }[] = [];
    neighbors.push(getCanonicalVertex(face, resolution, I - 1, 0));
    neighbors.push(getCanonicalVertex(face, resolution, I + 1, 0));
    neighbors.push(getCanonicalVertex(face, resolution, I - 1, 1));
    neighbors.push(getCanonicalVertex(face, resolution, I, 1));
    if (nE === 0) {
      neighbors.push(getCanonicalVertex(nF, resolution, s - 1, 1));
      neighbors.push(getCanonicalVertex(nF, resolution, s, 1));
    } else if (nE === 1) {
      neighbors.push(getCanonicalVertex(nF, resolution, N - s - 1, s));
      neighbors.push(getCanonicalVertex(nF, resolution, N - s, s - 1));
    } else {
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s));
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s - 1));
    }
    return neighbors;
  }

  if (isEdge1) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][1];
    const s = N - J;
    const neighbors: { face: number; I: number; J: number }[] = [];
    neighbors.push(getCanonicalVertex(face, resolution, I + 1, J - 1));
    neighbors.push(getCanonicalVertex(face, resolution, I - 1, J + 1));
    neighbors.push(getCanonicalVertex(face, resolution, I - 1, J));
    neighbors.push(getCanonicalVertex(face, resolution, I, J - 1));
    if (nE === 0) {
      neighbors.push(getCanonicalVertex(nF, resolution, s - 1, 1));
      neighbors.push(getCanonicalVertex(nF, resolution, s, 1));
    } else if (nE === 1) {
      neighbors.push(getCanonicalVertex(nF, resolution, N - s - 1, s));
      neighbors.push(getCanonicalVertex(nF, resolution, N - s, s - 1));
    } else {
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s));
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s - 1));
    }
    return neighbors;
  }

  if (isEdge2) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[face][2];
    const s = J;
    const neighbors: { face: number; I: number; J: number }[] = [];
    neighbors.push(getCanonicalVertex(face, resolution, 0, J - 1));
    neighbors.push(getCanonicalVertex(face, resolution, 0, J + 1));
    neighbors.push(getCanonicalVertex(face, resolution, 1, J - 1));
    neighbors.push(getCanonicalVertex(face, resolution, 1, J));
    if (nE === 0) {
      neighbors.push(getCanonicalVertex(nF, resolution, s - 1, 1));
      neighbors.push(getCanonicalVertex(nF, resolution, s, 1));
    } else if (nE === 1) {
      neighbors.push(getCanonicalVertex(nF, resolution, N - s - 1, s));
      neighbors.push(getCanonicalVertex(nF, resolution, N - s, s - 1));
    } else {
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s));
      neighbors.push(getCanonicalVertex(nF, resolution, 1, N - s - 1));
    }
    return neighbors;
  }

  // Strictly interior
  return [
    getCanonicalVertex(face, resolution, I + 1, J),
    getCanonicalVertex(face, resolution, I, J + 1),
    getCanonicalVertex(face, resolution, I - 1, J + 1),
    getCanonicalVertex(face, resolution, I - 1, J),
    getCanonicalVertex(face, resolution, I, J - 1),
    getCanonicalVertex(face, resolution, I + 1, J - 1),
  ];
}

/**
 * Orders a set of spherical circumcenters cyclically around a center unit normal.
 */
function orderCyclic(center: Vector3D, points: Vector3D[]): Vector3D[] {
  const ref: Vector3D = Math.abs(center[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const d = dotProduct(ref, center);
  const u: Vector3D = [ref[0] - d * center[0], ref[1] - d * center[1], ref[2] - d * center[2]];
  const uLen = Math.hypot(u[0], u[1], u[2]);
  const uAxis: Vector3D = [u[0] / uLen, u[1] / uLen, u[2] / uLen];

  const vAxis: Vector3D = [
    center[1] * uAxis[2] - center[2] * uAxis[1],
    center[2] * uAxis[0] - center[0] * uAxis[2],
    center[0] * uAxis[1] - center[1] * uAxis[0],
  ];

  const scored = points.map((pt) => {
    const x = dotProduct(pt, uAxis);
    const y = dotProduct(pt, vAxis);
    return { pt, angle: Math.atan2(y, x) };
  });

  scored.sort((a, b) => a.angle - b.angle);
  return scored.map((s) => s.pt);
}

/**
 * Resolves any primal or dual TriHexId to its unique canonical dual vertex coordinates.
 */
/**
 * Internal helper returning the canonical dual vertex coordinates for any valid primal or dual ID.
 */
export function resolveCanonicalDualVertex(id: TriHexId): {
  face: number;
  resolution: number;
  I: number;
  J: number;
  isCorner: boolean;
} {
  validateCellId(id);

  let face: number;
  let resolution: number;
  let I: number;
  let J: number;

  if (isDualCellId(id)) {
    const unpacked = unpackDualCellId(id);
    face = unpacked.face;
    resolution = unpacked.resolution;
    I = unpacked.I;
    J = unpacked.J;
  } else {
    const unpacked = unpackTriHexId(id);
    face = unpacked.face;
    resolution = unpacked.resolution;
    const N = 1 << resolution;
    const [a] = mortonToCorners(unpacked.morton, resolution);
    I = Math.round(a[0] * N);
    J = Math.round(a[1] * N);
  }

  const can = getCanonicalVertex(face, resolution, I, J);
  return { face: can.face, resolution, I: can.I, J: can.J, isCorner: can.isCorner };
}

/**
 * Fast center-coordinate lookup for any valid primal or dual TriHexId interpreted as a dual Voronoi cell.
 * Skips circumcenter, cyclic ordering, and neighbor computation.
 */
export function dualCellToLatLng(id: TriHexId): GeoCoord {
  validateCellId(id);
  const hi = Number(id >> 32n);
  if ((hi & 0x200000) !== 0) {
    const lo = Number(id & LOW32_MASK);
    const face = (hi >>> 26) & 0x1f;
    const resolution = (hi >>> 22) & 0x0f;
    const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
    const J = (lo >>> 10) & 0xffff;
    const N = 1 << resolution;
    return inverseProjectFromFace(face, I / N, J / N);
  }
  const can = resolveCanonicalDualVertex(id);
  const N = 1 << can.resolution;
  return inverseProjectFromFace(can.face, can.I / N, can.J / N);
}

/**
 * Constructs the genuine spherical Voronoi dual cell (HexDual) for a given TriHexId.
 *
 * Accepts either a primal triangle cell ID or a dual Voronoi cell ID.
 * Returns the exact Voronoi polygon boundary (5 vertices for 12 pentagonal singularities,
 * 6 vertices for regular hexagons) and exact edge-sharing dual neighbors.
 */
export function getHexDual(id: TriHexId): HexDual {
  const can = resolveCanonicalDualVertex(id);
  const canonicalDualId = packDualCellId(can.face, can.resolution, can.I, can.J);
  const N = 1 << can.resolution;
  const centerGeo = inverseProjectFromFace(can.face, can.I / N, can.J / N);
  const boundary = getHexDualBoundary(canonicalDualId);
  const neighborIds = getHexNeighbors(canonicalDualId);
  const isPentagon = boundary.length === 5;

  return {
    id: canonicalDualId,
    center: centerGeo,
    boundary,
    neighbors: neighborIds,
    isPentagon,
    degree: isPentagon ? 5 : 6,
  };
}

/**
 * Returns the exact neighbor cells in the spherical Voronoi dual graph.
 *
 * For regular cells: returns exactly 6 edge-sharing hexagonal dual neighbors.
 * For the 12 icosahedral singularities: returns exactly 5 pentagonal dual neighbors.
 * Every reported neighbor shares a complete dual edge with the origin cell.
 *
 * Fast path: skips spherical circumcenter computation and cyclic boundary ordering,
 * producing the exact same neighbor IDs and order as `getHexDual(id).neighbors`.
 */
export function getHexNeighbors(id: TriHexId): TriHexId[] {
  validateCellId(id);
  const hi = Number(id >> 32n);
  if ((hi & 0x200000) !== 0) {
    const lo = Number(id & LOW32_MASK);
    const face = (hi >>> 26) & 0x1f;
    const resolution = (hi >>> 22) & 0x0f;
    const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
    const J = (lo >>> 10) & 0xffff;
    const N = 1 << resolution;
    // Fast strictly-interior path: all 6 neighbors are also strictly interior (no canonicalization needed).
    if (I > 1 && J > 1 && I + J < N - 1) {
      const prefix = DUAL_PREFIX[face * 16 + resolution];
      return [
        prefix | (BigInt(I + 1) << I_SHIFT) | BigInt(J << 10),
        prefix | (BigInt(I) << I_SHIFT) | BigInt((J + 1) << 10),
        prefix | (BigInt(I - 1) << I_SHIFT) | BigInt((J + 1) << 10),
        prefix | (BigInt(I - 1) << I_SHIFT) | BigInt(J << 10),
        prefix | (BigInt(I) << I_SHIFT) | BigInt((J - 1) << 10),
        prefix | (BigInt(I + 1) << I_SHIFT) | BigInt((J - 1) << 10),
      ];
    }
  }
  const can = resolveCanonicalDualVertex(id);
  const neighborVerts = getNeighborVertices(can.face, can.resolution, can.I, can.J);
  const out = new Array<TriHexId>(neighborVerts.length);
  for (let i = 0; i < neighborVerts.length; i++) {
    const nv = neighborVerts[i];
    out[i] = packDualCellId(nv.face, can.resolution, nv.I, nv.J);
  }
  return out;
}

/**
 * Returns the exact spherical Voronoi boundary coordinates of the dual cell
 * (6 vertices for regular hexagons, 5 vertices for pentagonal singularities).
 *
 * Fast path: skips neighbor vertex lookup, ID packing, and temporary 3D/sort allocations.
 */
export function getHexDualBoundary(id: TriHexId): GeoCoord[] {
  validateCellId(id);
  const hi = Number(id >> 32n);

  // Zero-alloc strictly-interior fast path for dual cells (>99.8% of practical resolutions).
  if ((hi & 0x200000) !== 0) {
    const lo = Number(id & LOW32_MASK);
    const face = (hi >>> 26) & 0x1f;
    const resolution = (hi >>> 22) & 0x0f;
    const I = ((hi & 0x3ff) << 6) | (lo >>> 26);
    const J = (lo >>> 10) & 0xffff;
    const N = 1 << resolution;

    if (I > 0 && J > 0 && I + J < N) {
      const invN = 1 / N;
      faceBarycentricToXYZInto(face, I * invN, J * invN, _vBuf, 0);
      faceBarycentricToXYZInto(face, (I + 1) * invN, J * invN, _vBuf, 3);
      faceBarycentricToXYZInto(face, I * invN, (J + 1) * invN, _vBuf, 6);
      faceBarycentricToXYZInto(face, (I - 1) * invN, (J + 1) * invN, _vBuf, 9);
      faceBarycentricToXYZInto(face, (I - 1) * invN, J * invN, _vBuf, 12);
      faceBarycentricToXYZInto(face, I * invN, (J - 1) * invN, _vBuf, 15);
      faceBarycentricToXYZInto(face, (I + 1) * invN, (J - 1) * invN, _vBuf, 18);

      computeCircumcenterInto(_vBuf, 0, 3, 6, _ccBuf, 0);
      computeCircumcenterInto(_vBuf, 0, 6, 9, _ccBuf, 3);
      computeCircumcenterInto(_vBuf, 0, 9, 12, _ccBuf, 6);
      computeCircumcenterInto(_vBuf, 0, 12, 15, _ccBuf, 9);
      computeCircumcenterInto(_vBuf, 0, 15, 18, _ccBuf, 12);
      computeCircumcenterInto(_vBuf, 0, 18, 3, _ccBuf, 15);

      const cx = _vBuf[0];
      const cy = _vBuf[1];
      const cz = _vBuf[2];
      let ux: number;
      let uy: number;
      let uz: number;
      if (Math.abs(cx) < 0.9) {
        ux = 1 - cx * cx;
        uy = -cx * cy;
        uz = -cx * cz;
      } else {
        ux = -cy * cx;
        uy = 1 - cy * cy;
        uz = -cy * cz;
      }
      const uLen = Math.hypot(ux, uy, uz);
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;

      const vx = cy * uz - cz * uy;
      const vy = cz * ux - cx * uz;
      const vz = cx * uy - cy * ux;

      let minIdx = 0;
      let minAng = Infinity;
      for (let k = 0; k < 6; k++) {
        const o = k * 3;
        const px = _ccBuf[o];
        const py = _ccBuf[o + 1];
        const pz = _ccBuf[o + 2];
        const ang = Math.atan2(px * vx + py * vy + pz * vz, px * ux + py * uy + pz * uz);
        _angBuf[k] = ang;
        if (ang < minAng) {
          minAng = ang;
          minIdx = k;
        }
      }

      const nextIdx = (minIdx + 1) % 6;
      const prevIdx = (minIdx + 5) % 6;
      const dNext = (_angBuf[nextIdx] - minAng + TWO_PI) % TWO_PI;
      const dPrev = (_angBuf[prevIdx] - minAng + TWO_PI) % TWO_PI;
      const step = dNext <= dPrev ? 1 : 5;

      const out = new Array<GeoCoord>(6);
      let idx = minIdx;
      for (let k = 0; k < 6; k++) {
        const o = idx * 3;
        const pz = _ccBuf[o + 2];
        const czClamped = pz < -1 ? -1 : pz > 1 ? 1 : pz;
        out[k] = {
          lat: Math.asin(czClamped) * RAD2DEG,
          lng: Math.atan2(_ccBuf[o + 1], _ccBuf[o]) * RAD2DEG,
        };
        idx = (idx + step) % 6;
      }
      return out;
    }
  }

  const can = resolveCanonicalDualVertex(id);
  const N = 1 << can.resolution;
  const center3D =
    can.I > 0 && can.J > 0 && can.I + can.J < N
      ? faceBarycentricToVector3D(can.face, can.I / N, can.J / N)
      : (() => {
          const g = inverseProjectFromFace(can.face, can.I / N, can.J / N);
          return geoToVector3D(g.lat, g.lng);
        })();
  const circumcenters = getCircumcentersForVertex(can.face, can.resolution, can.I, can.J);
  const ordered3D = orderCyclic(center3D, circumcenters);
  const out = new Array<GeoCoord>(ordered3D.length);
  for (let i = 0; i < ordered3D.length; i++) {
    out[i] = vector3DToGeo(ordered3D[i]);
  }
  return out;
}

/** Unit axial steps for the 6 neighbors of an interior dual Voronoi vertex */
const HEX_DIR_I = [1, 0, -1, -1, 0, 1];
const HEX_DIR_J = [0, 1, 1, 0, -1, -1];

/**
 * Expands a breadth-first search on the hexagonal Voronoi dual graph up to radius k.
 * For regular hexagonal regions:
 *  - radius 0: [origin] (1 cell)
 *  - radius 1: 7 cells (1 center + 6 neighbors)
 *  - radius 2: 19 cells (matching the hexagonal formula 1 + 3k(k+1) = 19)
 */
export function hexRing(originId: TriHexId, radius: number): TriHexId[] {
  validateCellId(originId);
  validateRadius(radius, MAX_HEX_RING_RADIUS);

  const can = resolveCanonicalDualVertex(originId);
  const rootId = packDualCellId(can.face, can.resolution, can.I, can.J);

  if (radius === 0) return [rootId];

  // Provably exact same-face fast path: when the entire k-disk stays strictly inside
  // the open interior of one icosahedron face, no seam or pentagon can be reached.
  const N = 1 << can.resolution;
  if (can.I > radius && can.J > radius && can.I + can.J < N - radius) {
    const total = 1 + 3 * radius * (radius + 1);
    const cells: TriHexId[] = new Array<TriHexId>(total);
    cells[0] = rootId;
    let idx = 1;
    for (let ring = 1; ring <= radius; ring++) {
      let curI = can.I + HEX_DIR_I[4] * ring;
      let curJ = can.J + HEX_DIR_J[4] * ring;
      for (let side = 0; side < 6; side++) {
        const stepI = HEX_DIR_I[side];
        const stepJ = HEX_DIR_J[side];
        for (let step = 0; step < ring; step++) {
          cells[idx++] = packDualCellId(can.face, can.resolution, curI, curJ);
          curI += stepI;
          curJ += stepJ;
        }
      }
    }
    return cells;
  }

  // General seam- and pentagon-safe BFS using native bigint keys (no string allocations).
  const visited = new Set<bigint>([rootId]);
  let frontier: TriHexId[] = [rootId];
  const cells: TriHexId[] = [rootId];

  for (let distance = 1; distance <= radius; distance++) {
    const next: TriHexId[] = [];
    for (const cell of frontier) {
      for (const neighbour of getHexNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
          cells.push(neighbour);
        }
      }
    }
    frontier = next;
  }

  return cells;
}

/**
 * Canonical alias for getHexNeighbors: returns exact neighbors in the spherical Voronoi dual lattice.
 * Degree 6 for regular hexagons, degree 5 for the 12 pentagonal Euler singularities.
 */
export const getDualNeighbors = getHexNeighbors;

/**
 * Canonical alias for hexRing: expands a BFS disk on the spherical Voronoi dual graph up to radius k.
 * For regular hexagonal regions: radius 0 = 1, radius 1 = 7, radius 2 = 19 (exact 1 + 3k(k+1) formula).
 */
export const getDualDisk = hexRing;

/**
 * Canonical alias for getHexDualBoundary: returns the perimeter coordinates of the spherical Voronoi dual cell.
 * (6 vertices for regular hexagons, 5 vertices for pentagonal Euler singularities).
 */
export const getDualBoundary = getHexDualBoundary;

/**
 * Returns true if the given cell ID represents one of the 12 pentagonal Euler singularities.
 */
export function isPentagon(id: TriHexId): boolean {
  if (!isDualCellId(id)) return false;
  validateCellId(id);
  const { face, resolution, I, J } = unpackDualCellId(id);
  const can = getCanonicalVertex(face, resolution, I, J);
  return can.isCorner;
}

/**
 * Returns the 12 canonical dual cell IDs corresponding to the 12 icosahedral vertices at the given resolution.
 */
export function getPentagonCells(resolution: number): TriHexId[] {
  validateResolution(resolution);
  const N = 1 << resolution;
  const pentagons: TriHexId[] = [];
  const seen = new Set<string>();

  for (let icoV = 0; icoV < 12; icoV++) {
    const meetingFaces = VERTEX_FACES[icoV];
    const canFace = Math.min(...meetingFaces);
    const [v0, v1] = ICOSAHEDRON_FACES[canFace];
    let canI = 0;
    let canJ = 0;
    if (v0 === icoV) {
      canI = 0;
      canJ = 0;
    } else if (v1 === icoV) {
      canI = N;
      canJ = 0;
    } else {
      canI = 0;
      canJ = N;
    }

    const id = packDualCellId(canFace, resolution, canI, canJ);
    const key = id.toString();
    if (!seen.has(key)) {
      seen.add(key);
      pentagons.push(id);
    }
  }

  return pentagons;
}

/**
 * Extracts the resolution level (0 to 15) from any valid TriHexId.
 */
export function getCellResolution(id: TriHexId): number {
  validateCellId(id);
  return Number((id >> BIT_LAYOUT.RES_SHIFT) & 0x0fn);
}

/**
 * Extracts the icosahedron face index (0 to 19) from any valid TriHexId.
 */
export function getCellFace(id: TriHexId): number {
  validateCellId(id);
  return Number((id >> BIT_LAYOUT.FACE_SHIFT) & 0x1fn);
}

/**
 * Directly projects geographic coordinates (lat, lng) to the enclosing spherical Voronoi dual cell.
 */
export function latLngToDualCell(lat: number, lng: number, resolution: number): TriHexId {
  validateCoordinates(lat, lng);
  validateResolution(resolution);

  projectGeoToFaceScratch(lat, lng);
  const face = PROJ_SCRATCH[0];
  const u = PROJ_SCRATCH[1];
  const v = PROJ_SCRATCH[2];
  const px = PROJ_SCRATCH[3];
  const py = PROJ_SCRATCH[4];
  const pz = PROJ_SCRATCH[5];

  const N = 1 << resolution;
  const invN = 1 / N;

  const su = u * N;
  const sv = v * N;
  let i0 = Math.floor(su);
  let j0 = Math.floor(sv);
  if (i0 < 0) i0 = 0;
  if (j0 < 0) j0 = 0;
  if (i0 >= N) i0 = N - 1;
  if (j0 >= N) j0 = N - 1;
  if (i0 + j0 >= N) {
    if (su - i0 <= sv - j0) {
      i0 = Math.max(0, N - 1 - j0);
    } else {
      j0 = Math.max(0, N - 1 - i0);
    }
  }

  let c0i: number;
  let c0j: number;
  let c1i: number;
  let c1j: number;
  let c2i: number;
  let c2j: number;
  if (su - i0 + (sv - j0) <= 1 || i0 + j0 === N - 1) {
    c0i = i0;
    c0j = j0;
    c1i = i0 + 1;
    c1j = j0;
    c2i = i0;
    c2j = j0 + 1;
  } else {
    c0i = i0 + 1;
    c0j = j0;
    c1i = i0 + 1;
    c1j = j0 + 1;
    c2i = i0;
    c2j = j0 + 1;
  }

  faceBarycentricToXYZInto(face, c0i * invN, c0j * invN, _vBuf, 0);
  faceBarycentricToXYZInto(face, c1i * invN, c1j * invN, _vBuf, 3);
  faceBarycentricToXYZInto(face, c2i * invN, c2j * invN, _vBuf, 6);

  const d0 = px * _vBuf[0] + py * _vBuf[1] + pz * _vBuf[2];
  const d1 = px * _vBuf[3] + py * _vBuf[4] + pz * _vBuf[5];
  const d2 = px * _vBuf[6] + py * _vBuf[7] + pz * _vBuf[8];

  let bestI = c0i;
  let bestJ = c0j;
  let maxDot = d0;
  if (d1 > maxDot) {
    maxDot = d1;
    bestI = c1i;
    bestJ = c1j;
  }
  if (d2 > maxDot) {
    bestI = c2i;
    bestJ = c2j;
  }

  if (bestI > 0 && bestJ > 0 && bestI + bestJ < N) {
    return DUAL_PREFIX[face * 16 + resolution] | (BigInt(bestI) << I_SHIFT) | BigInt(bestJ << 10);
  }
  const can = getCanonicalVertex(face, resolution, bestI, bestJ);
  return packDualCellId(can.face, resolution, can.I, can.J);
}

/**
 * Returns the three spherical Voronoi dual cells corresponding to the three vertices of a primal triangle.
 */
export function primalToDualCells(id: TriHexId): [TriHexId, TriHexId, TriHexId] {
  if (isDualCellId(id)) {
    throw new TypeError(
      `Expected primal triangle cell ID, received dual Voronoi cell ID 0x${id.toString(16)}`
    );
  }
  validateCellId(id);
  const { face, resolution, morton } = unpackTriHexId(id);
  const corners = mortonToCorners(morton, resolution);
  const N = 1 << resolution;

  const dualCells = corners.map(([cu, cv]) => {
    const I = Math.round(cu * N);
    const J = Math.round(cv * N);
    const can = getCanonicalVertex(face, resolution, I, J);
    return packDualCellId(can.face, resolution, can.I, can.J);
  });

  return [dualCells[0], dualCells[1], dualCells[2]];
}

/**
 * Returns all incident primal triangular cells meeting at the vertex of a dual Voronoi cell.
 * Returns 6 primal triangles for regular hexagons, and 5 for the 12 pentagonal singularities.
 */
export function dualToPrimalCells(id: TriHexId): TriHexId[] {
  if (!isDualCellId(id)) {
    throw new TypeError(
      `Expected dual Voronoi cell ID, received primal triangle cell ID 0x${id.toString(16)}`
    );
  }
  validateCellId(id);
  const { face, resolution, I, J } = unpackDualCellId(id);
  const can = getCanonicalVertex(face, resolution, I, J);
  const N = 1 << resolution;
  const isC0 = can.I === 0 && can.J === 0;
  const isC1 = can.I === N && can.J === 0;
  const isC2 = can.I === 0 && can.J === N;

  const triangles: TriHexId[] = [];
  const seen = new Set<string>();

  const addPrimalCell = (f: number, u: number, v: number) => {
    const { morton } = barycentricToMorton(u, v, resolution);
    const cellId = packTriHexId(f, resolution, morton);
    const key = cellId.toString();
    if (!seen.has(key)) {
      seen.add(key);
      triangles.push(cellId);
    }
  };

  if (isC0 || isC1 || isC2) {
    const icoV = isC0
      ? ICOSAHEDRON_FACES[can.face][0]
      : isC1
        ? ICOSAHEDRON_FACES[can.face][1]
        : ICOSAHEDRON_FACES[can.face][2];
    const meetingFaces = VERTEX_FACES[icoV];
    for (const f of meetingFaces) {
      const [v0, v1] = ICOSAHEDRON_FACES[f];
      let u = 0;
      let v = 0;
      if (v0 === icoV) {
        u = 1 / (3 * N);
        v = 1 / (3 * N);
      } else if (v1 === icoV) {
        u = 1 - 2 / (3 * N);
        v = 1 / (3 * N);
      } else {
        u = 1 / (3 * N);
        v = 1 - 2 / (3 * N);
      }
      addPrimalCell(f, u, v);
    }
    return triangles;
  }

  for (const t of getFaceTrianglesTouching(N, can.I, can.J)) {
    addPrimalCell(can.face, t.u, t.v);
  }

  if (can.J === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[can.face][0];
    const s = N - can.I;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addPrimalCell(nF, t.u, t.v);
    }
  } else if (can.I + can.J === N) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[can.face][1];
    const s = N - can.J;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addPrimalCell(nF, t.u, t.v);
    }
  } else if (can.I === 0) {
    const [nF, nE] = FACE_EDGE_NEIGHBORS[can.face][2];
    const s = can.J;
    let u = 0;
    let v = 0;
    if (nE === 0) {
      u = s;
      v = 0;
    } else if (nE === 1) {
      u = N - s;
      v = s;
    } else {
      u = 0;
      v = N - s;
    }
    for (const t of getFaceTrianglesTouching(N, u, v)) {
      addPrimalCell(nF, t.u, t.v);
    }
  }

  return triangles;
}

// src/constants.ts
var PHI = (1 + Math.sqrt(5)) / 2;
var NORM = Math.sqrt(1 + PHI * PHI);
var A = 1 / NORM;
var B = PHI / NORM;
var ICOSAHEDRON_VERTICES = [
  [-A, B, 0],
  // 0
  [A, B, 0],
  // 1
  [-A, -B, 0],
  // 2
  [A, -B, 0],
  // 3
  [0, -A, B],
  // 4
  [0, A, B],
  // 5
  [0, -A, -B],
  // 6
  [0, A, -B],
  // 7
  [B, 0, -A],
  // 8
  [B, 0, A],
  // 9
  [-B, 0, -A],
  // 10
  [-B, 0, A]
  // 11
];
var ICOSAHEDRON_FACES = [
  // 5 faces around vertex 0
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  // 5 adjacent faces
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  // 5 faces around vertex 3
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  // 5 adjacent faces
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1]
];
var FACE_NORMALS = ICOSAHEDRON_FACES.map(([i0, i1, i2]) => {
  const v0 = ICOSAHEDRON_VERTICES[i0];
  const v1 = ICOSAHEDRON_VERTICES[i1];
  const v2 = ICOSAHEDRON_VERTICES[i2];
  const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
  const e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
  const cross = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0]
  ];
  const len = Math.hypot(cross[0], cross[1], cross[2]);
  return [cross[0] / len, cross[1] / len, cross[2] / len];
});
var FACE_CENTROIDS = ICOSAHEDRON_FACES.map(([i0, i1, i2]) => {
  const v0 = ICOSAHEDRON_VERTICES[i0];
  const v1 = ICOSAHEDRON_VERTICES[i1];
  const v2 = ICOSAHEDRON_VERTICES[i2];
  const cx = (v0[0] + v1[0] + v2[0]) / 3;
  const cy = (v0[1] + v1[1] + v2[1]) / 3;
  const cz = (v0[2] + v1[2] + v2[2]) / 3;
  const len = Math.hypot(cx, cy, cz);
  return [cx / len, cy / len, cz / len];
});
var FACE_EDGE_NEIGHBORS = (() => {
  const neighbors = Array.from({ length: 20 }, () => []);
  for (let f = 0; f < 20; f++) {
    const [v0, v1, v2] = ICOSAHEDRON_FACES[f];
    const fEdges = [
      [v0, v1],
      [v1, v2],
      [v2, v0]
    ];
    for (let e = 0; e < 3; e++) {
      const [a, b] = fEdges[e];
      let matched = false;
      for (let f2 = 0; f2 < 20; f2++) {
        if (f === f2) continue;
        const [u0, u1, u2] = ICOSAHEDRON_FACES[f2];
        const f2Edges = [
          [u0, u1],
          [u1, u2],
          [u2, u0]
        ];
        for (let e2 = 0; e2 < 3; e2++) {
          const [c, d] = f2Edges[e2];
          if (a === d && b === c) {
            neighbors[f][e] = [f2, e2];
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
      if (!matched) {
        throw new Error(
          `Icosahedron seam topology error: no matching edge for face ${f} edge ${e}`
        );
      }
    }
  }
  return neighbors;
})();
var VERTEX_FACES = (() => {
  const vFaces = Array.from({ length: 12 }, () => []);
  for (let f = 0; f < 20; f++) {
    const [v0, v1, v2] = ICOSAHEDRON_FACES[f];
    vFaces[v0].push(f);
    vFaces[v1].push(f);
    vFaces[v2].push(f);
  }
  for (let v = 0; v < 12; v++) {
    const faces = vFaces[v];
    const ordered = [faces[0]];
    const remaining = new Set(faces.slice(1));
    while (remaining.size > 0) {
      const current = ordered[ordered.length - 1];
      let nextFace = null;
      for (let e = 0; e < 3; e++) {
        const [nF] = FACE_EDGE_NEIGHBORS[current][e];
        if (remaining.has(nF)) {
          nextFace = nF;
          break;
        }
      }
      if (nextFace !== null) {
        ordered.push(nextFace);
        remaining.delete(nextFace);
      } else {
        break;
      }
    }
    vFaces[v] = ordered;
  }
  return vFaces;
})();

// src/icosahedron.ts
var DEG2RAD = Math.PI / 180;
var RAD2DEG = 180 / Math.PI;
var EARTH_RADIUS_METERS = 63710088e-1;
var F_NX = new Float64Array(20);
var F_NY = new Float64Array(20);
var F_NZ = new Float64Array(20);
var F_V0X = new Float64Array(20);
var F_V0Y = new Float64Array(20);
var F_V0Z = new Float64Array(20);
var F_V1X = new Float64Array(20);
var F_V1Y = new Float64Array(20);
var F_V1Z = new Float64Array(20);
var F_V2X = new Float64Array(20);
var F_V2Y = new Float64Array(20);
var F_V2Z = new Float64Array(20);
var F_E1X = new Float64Array(20);
var F_E1Y = new Float64Array(20);
var F_E1Z = new Float64Array(20);
var F_E2X = new Float64Array(20);
var F_E2Y = new Float64Array(20);
var F_E2Z = new Float64Array(20);
var F_D = new Float64Array(20);
var F_D00 = new Float64Array(20);
var F_D01 = new Float64Array(20);
var F_D11 = new Float64Array(20);
var F_DENOM = new Float64Array(20);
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
function geoToVector3D(lat, lng) {
  const phi = lat * DEG2RAD;
  const lambda = lng * DEG2RAD;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lambda), cosPhi * Math.sin(lambda), Math.sin(phi)];
}
function vector3DToGeo(v) {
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
function dotProduct(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function crossProduct(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-15) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}
function slerp(v0, v1, t) {
  let dot = dotProduct(v0, v1);
  dot = Math.max(-1, Math.min(1, dot));
  if (dot > 0.999995) {
    return normalize([
      v0[0] + t * (v1[0] - v0[0]),
      v0[1] + t * (v1[1] - v0[1]),
      v0[2] + t * (v1[2] - v0[2])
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
function geodesicDistance(coordA, coordB) {
  const lat1 = coordA.lat * DEG2RAD;
  const lat2 = coordB.lat * DEG2RAD;
  const dLat = (coordB.lat - coordA.lat) * DEG2RAD;
  const dLng = (coordB.lng - coordA.lng) * DEG2RAD;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(Math.max(0, a)), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_METERS * c;
}
var PROJ_SCRATCH = new Float64Array(6);
function projectGeoToFaceScratch(lat, lng) {
  const phi = lat * DEG2RAD;
  const lambda = lng * DEG2RAD;
  const cosPhi = Math.cos(phi);
  const vx = cosPhi * Math.cos(lambda);
  const vy = cosPhi * Math.sin(lambda);
  const vz = Math.sin(phi);
  PROJ_SCRATCH[3] = vx;
  PROJ_SCRATCH[4] = vy;
  PROJ_SCRATCH[5] = vz;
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
  const fallback = projectToFace([vx, vy, vz]);
  PROJ_SCRATCH[0] = fallback.face;
  PROJ_SCRATCH[1] = fallback.u;
  PROJ_SCRATCH[2] = fallback.v;
}
function projectToFace(vec) {
  const vx = vec[0];
  const vy = vec[1];
  const vz = vec[2];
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
        v: clampedV
      };
    }
    if (minBary > bestMinBary) {
      bestMinBary = minBary;
      bestFace = f;
      bestU = Math.max(0, Math.min(1, u));
      bestV = Math.max(0, Math.min(1, v));
    }
  }
  if (bestU + bestV > 1) {
    const sum = bestU + bestV;
    bestU /= sum;
    bestV /= sum;
  }
  return { face: bestFace, u: bestU, v: bestV };
}
function inverseProjectFromFace(face, u, v) {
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
function faceBarycentricToXYZInto(face, u, v, out, offset) {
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
function inverseProjectFromFaceInto(face, u, v, out, offset) {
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
function faceBarycentricToVector3D(face, u, v) {
  const w = 1 - u - v;
  const qx = w * F_V0X[face] + u * F_V1X[face] + v * F_V2X[face];
  const qy = w * F_V0Y[face] + u * F_V1Y[face] + v * F_V2Y[face];
  const qz = w * F_V0Z[face] + u * F_V1Z[face] + v * F_V2Z[face];
  const len = Math.hypot(qx, qy, qz);
  if (len < 1e-15) return [0, 0, 1];
  return [qx / len, qy / len, qz / len];
}

// src/types.ts
var BIT_LAYOUT = {
  FACE_BITS: 5n,
  RES_BITS: 4n,
  MORTON_BITS: 54n,
  FACE_SHIFT: 58n,
  RES_SHIFT: 54n,
  MORTON_SHIFT: 0n,
  FACE_MASK: 0x1fn << 58n,
  RES_MASK: 0x0fn << 54n,
  MORTON_MASK: (1n << 54n) - 1n,
  SIGN_GUARD_BIT: 63n,
  MAX_SIGNED_INT64: 0x7fffffffffffffffn,
  MAX_RESOLUTION: 15,
  TOTAL_FACES: 20,
  TOTAL_VERTICES: 12,
  TOTAL_EDGES: 30
};
var EDGE_BIT_LAYOUT = {
  EDGE_FLAG_BIT: 52n,
  EDGE_FLAG_MASK: 1n << 52n,
  EDGE_INDEX_SHIFT: 49n,
  EDGE_INDEX_BITS: 3n,
  EDGE_INDEX_MASK: 0x7n << 49n,
  ORIGIN_MASK: ~(1n << 52n | 0x7n << 49n) & BIT_LAYOUT.MAX_SIGNED_INT64
};

// src/validation.ts
var HEX_STRING_REGEX = /^(0x)?[0-9a-fA-F]{1,16}$/;
var LOW32_MASK = 0xffffffffn;
var MAX_MORTON_BY_RES = new Int32Array(16);
for (let r = 0; r < 16; r++) {
  MAX_MORTON_BY_RES[r] = r === 0 ? 0 : (1 << r * 2) - 1;
}
var PRIMAL_PREFIX = (() => {
  const arr = new Array(20 * 16);
  for (let f = 0; f < 20; f++) {
    const fb = BigInt(f) << BIT_LAYOUT.FACE_SHIFT;
    for (let r = 0; r < 16; r++) {
      arr[f * 16 + r] = fb | BigInt(r) << BIT_LAYOUT.RES_SHIFT;
    }
  }
  return arr;
})();
var DUAL_PREFIX = (() => {
  const dualBit = 1n << 53n;
  return PRIMAL_PREFIX.map((p) => p | dualBit);
})();
function validateCellId(id) {
  if (typeof id !== "bigint") {
    throw new TypeError(`Expected BigInt for TriHexId, received ${typeof id}`);
  }
  if (id < 0n || id > BIT_LAYOUT.MAX_SIGNED_INT64) {
    throw new RangeError(
      `TriHexId 0x${id.toString(16)} is out of signed 63-bit range [0, 0x7fffffffffffffff]`
    );
  }
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK);
  const face = hi >>> 26 & 31;
  if (face >= BIT_LAYOUT.TOTAL_FACES) {
    throw new RangeError(
      `TriHexId 0x${id.toString(16)} has invalid face ${face} (must be 0..${BIT_LAYOUT.TOTAL_FACES - 1})`
    );
  }
  const resolution = hi >>> 22 & 15;
  if ((hi & 2097152) !== 0) {
    const reservedHigh = hi >>> 10 & 2047;
    if (reservedHigh !== 0) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has non-zero reserved padding bits 42..52 (0x${reservedHigh.toString(16)})`
      );
    }
    const reservedLow = lo & 1023;
    if (reservedLow !== 0) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has non-zero reserved padding bits 0..9 (0x${reservedLow.toString(16)})`
      );
    }
    const N = 1 << resolution;
    const I = (hi & 1023) << 6 | lo >>> 26;
    const J = lo >>> 10 & 65535;
    if (I + J > N) {
      throw new RangeError(
        `Dual TriHexId 0x${id.toString(16)} has invalid coordinates (${I}, ${J}) for resolution ${resolution} (N=${N})`
      );
    }
  } else {
    if ((hi & 2097151) !== 0 || lo > MAX_MORTON_BY_RES[resolution]) {
      const lowerBits = id & (1n << 54n) - 1n;
      const maxMortonForRes = BigInt(MAX_MORTON_BY_RES[resolution]);
      throw new RangeError(
        `TriHexId 0x${id.toString(16)} has non-zero reserved bits or Morton code 0x${lowerBits.toString(16)} exceeding resolution ${resolution} capacity (max 0x${maxMortonForRes.toString(16)})`
      );
    }
  }
}
function isValidCell(input) {
  try {
    let id;
    if (typeof input === "string") {
      const clean = input.trim();
      if (!HEX_STRING_REGEX.test(clean)) return false;
      id = BigInt(clean.startsWith("0x") ? clean : `0x${clean}`);
    } else if (typeof input === "bigint") {
      id = input;
    } else {
      return false;
    }
    validateCellId(id);
    return true;
  } catch {
    return false;
  }
}
function validateCoordinates(lat, lng) {
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new TypeError(`Coordinates must be finite numbers. Received lat=${lat}, lng=${lng}`);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new RangeError(
      `Coordinates out of bounds: lat=${lat} (must be [-90, 90]), lng=${lng} (must be [-180, 180])`
    );
  }
}
function validateResolution(resolution) {
  if (typeof resolution !== "number" || !Number.isInteger(resolution) || resolution < 0 || resolution > BIT_LAYOUT.MAX_RESOLUTION) {
    throw new RangeError(
      `Resolution ${resolution} is invalid. Must be an integer between 0 and ${BIT_LAYOUT.MAX_RESOLUTION}`
    );
  }
}
function validateRadius(radius, maxRadius = 15) {
  if (typeof radius !== "number" || !Number.isInteger(radius)) {
    throw new TypeError(`Radius must be an integer. Received ${radius}`);
  }
  if (radius < 0) {
    throw new RangeError(`Radius must be non-negative. Received ${radius}`);
  }
  if (radius > maxRadius) {
    throw new RangeError(
      `Radius ${radius} exceeds maximum permitted limit (${maxRadius}) to prevent event-loop starvation`
    );
  }
}
function validateSameResolution(idAOrCells, idB) {
  if (Array.isArray(idAOrCells)) {
    if (idAOrCells.length <= 1) return;
    const firstRes = Number(idAOrCells[0] >> BIT_LAYOUT.RES_SHIFT & 0x0fn);
    for (let i = 1; i < idAOrCells.length; i++) {
      const res = Number(idAOrCells[i] >> BIT_LAYOUT.RES_SHIFT & 0x0fn);
      if (res !== firstRes) {
        throw new RangeError(
          `Resolution mismatch: cell 0x${idAOrCells[i].toString(16)} (res ${res}) and cell 0x${idAOrCells[0].toString(16)} (res ${firstRes}) must have identical resolutions`
        );
      }
    }
    return;
  }
  const idA = idAOrCells;
  const resA = Number(idA >> BIT_LAYOUT.RES_SHIFT & 0x0fn);
  const resB = Number(idB >> BIT_LAYOUT.RES_SHIFT & 0x0fn);
  if (resA !== resB) {
    throw new RangeError(
      `Resolution mismatch: cell 0x${idA.toString(16)} (res ${resA}) and cell 0x${idB.toString(16)} (res ${resB}) must have identical resolutions`
    );
  }
}
function validateHomogeneousType(idAOrCells, idB) {
  if (Array.isArray(idAOrCells)) {
    if (idAOrCells.length <= 1) return;
    const firstIsDual = (idAOrCells[0] >> 53n & 1n) === 1n;
    for (let i = 1; i < idAOrCells.length; i++) {
      const isDual = (idAOrCells[i] >> 53n & 1n) === 1n;
      if (isDual !== firstIsDual) {
        throw new TypeError(
          `Cannot perform operation between heterogeneous cell types: cell 0x${idAOrCells[0].toString(16)} is ${firstIsDual ? "dual" : "primal"}, but cell 0x${idAOrCells[i].toString(16)} is ${isDual ? "dual" : "primal"}`
        );
      }
    }
    return;
  }
  const idA = idAOrCells;
  const isDualA = (idA >> 53n & 1n) === 1n;
  const isDualB = (idB >> 53n & 1n) === 1n;
  if (isDualA !== isDualB) {
    throw new TypeError(
      `Cannot perform operation between heterogeneous cell types: cell 0x${idA.toString(16)} is ${isDualA ? "dual" : "primal"}, but cell 0x${idB.toString(16)} is ${isDualB ? "dual" : "primal"}`
    );
  }
}

// src/triangle-quadtree.ts
var LOW32_MASK2 = 0xffffffffn;
function packTriHexId(face, resolution, morton, _dualSector = 0, _topoCluster = 0) {
  if (typeof face !== "number" || !Number.isInteger(face) || face < 0 || face >= BIT_LAYOUT.TOTAL_FACES) {
    throw new RangeError(
      `Face ${face} must be an integer between 0 and ${BIT_LAYOUT.TOTAL_FACES - 1}`
    );
  }
  if (typeof resolution !== "number" || !Number.isInteger(resolution) || resolution < 0 || resolution > BIT_LAYOUT.MAX_RESOLUTION) {
    throw new RangeError(
      `Resolution ${resolution} must be an integer between 0 and ${BIT_LAYOUT.MAX_RESOLUTION}`
    );
  }
  if (typeof morton !== "bigint") {
    throw new TypeError(`Morton code must be a BigInt, received ${typeof morton}`);
  }
  const maxMorton = resolution === 0 ? 0n : (1n << BigInt(resolution * 2)) - 1n;
  if (morton < 0n || morton > maxMorton) {
    throw new RangeError(
      `Morton code ${morton} is invalid for resolution ${resolution} (must be in [0, ${maxMorton}])`
    );
  }
  let id = 0n;
  id |= BigInt(face) << BIT_LAYOUT.FACE_SHIFT;
  id |= BigInt(resolution) << BIT_LAYOUT.RES_SHIFT;
  id |= morton << BIT_LAYOUT.MORTON_SHIFT;
  return id;
}
function unpackTriHexId(id) {
  validateCellId(id);
  return {
    face: Number(id >> BIT_LAYOUT.FACE_SHIFT & 0x1fn),
    resolution: Number(id >> BIT_LAYOUT.RES_SHIFT & 0x0fn),
    morton: id & BIT_LAYOUT.MORTON_MASK,
    dualSector: 0,
    topoCluster: 0
  };
}
function barycentricToMortonInt(u, v, resolution) {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  let mortonNum = 0;
  for (let r = 0; r < resolution; r++) {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const dx = u - ax;
    const dy = v - ay;
    const det = e1x * e2y - e1y * e2x;
    const wB = Math.abs(det) > 1e-15 ? (dx * e2y - dy * e2x) / det : 0;
    const wC = Math.abs(det) > 1e-15 ? (e1x * dy - e1y * dx) / det : 0;
    const wA = 1 - wB - wC;
    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;
    let quad = 3;
    if (wA >= 0.5) {
      quad = 0;
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (wB >= 0.5) {
      quad = 1;
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (wC >= 0.5) {
      quad = 2;
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      quad = 3;
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
    mortonNum = mortonNum << 2 | quad;
  }
  return mortonNum;
}
function barycentricToMorton(u, v, resolution) {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  let mortonNum = 0;
  for (let r = 0; r < resolution; r++) {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const dx = u - ax;
    const dy = v - ay;
    const det = e1x * e2y - e1y * e2x;
    const wB = Math.abs(det) > 1e-15 ? (dx * e2y - dy * e2x) / det : 0;
    const wC = Math.abs(det) > 1e-15 ? (e1x * dy - e1y * dx) / det : 0;
    const wA = 1 - wB - wC;
    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;
    let quad = 3;
    if (wA >= 0.5) {
      quad = 0;
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (wB >= 0.5) {
      quad = 1;
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (wC >= 0.5) {
      quad = 2;
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      quad = 3;
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
    mortonNum = mortonNum << 2 | quad;
  }
  return {
    morton: BigInt(mortonNum),
    corners: [
      [ax, ay],
      [bx, by],
      [cx, cy]
    ]
  };
}
function mortonToGridInt(morton, resolution) {
  const N = 1 << resolution;
  let ax = 0;
  let ay = 0;
  let bx = N;
  let by = 0;
  let cx = 0;
  let cy = N;
  const mortonNum = Number(morton);
  for (let r = resolution - 1; r >= 0; r--) {
    const quad = mortonNum >>> r * 2 & 3;
    const mabx = ax + bx >> 1;
    const maby = ay + by >> 1;
    const mbcx = bx + cx >> 1;
    const mbcy = by + cy >> 1;
    const mcax = cx + ax >> 1;
    const mcay = cy + ay >> 1;
    if (quad === 0) {
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (quad === 1) {
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (quad === 2) {
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
  }
  const x = ax < bx ? ax < cx ? ax : cx : bx < cx ? bx : cx;
  const y = ay < by ? ay < cy ? ay : cy : by < cy ? by : cy;
  const up = ax + bx + cx - 3 * x === 1;
  return { ax, ay, bx, by, cx, cy, x, y, up };
}
function mortonNumToXYUpPacked(mortonNum, resolution) {
  const N = 1 << resolution;
  let ax = 0;
  let ay = 0;
  let bx = N;
  let by = 0;
  let cx = 0;
  let cy = N;
  for (let r = resolution - 1; r >= 0; r--) {
    const quad = mortonNum >>> r * 2 & 3;
    const mabx = ax + bx >> 1;
    const maby = ay + by >> 1;
    const mbcx = bx + cx >> 1;
    const mbcy = by + cy >> 1;
    const mcax = cx + ax >> 1;
    const mcay = cy + ay >> 1;
    if (quad === 0) {
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (quad === 1) {
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (quad === 2) {
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
  }
  const x = ax < bx ? ax < cx ? ax : cx : bx < cx ? bx : cx;
  const y = ay < by ? ay < cy ? ay : cy : by < cy ? by : cy;
  const up = ax + bx + cx - 3 * x === 1 ? 1 : 0;
  return x << 16 | y << 1 | up;
}
function gridToMortonInt(x, y, up, resolution) {
  let cx = x;
  let cy = y;
  let cup = up;
  let morton = 0;
  for (let r = resolution - 1; r >= 0; r--) {
    const h = 1 << r;
    const z = cx + cy + (cup ? 0 : 1);
    let quad;
    if (z < h) {
      quad = 0;
    } else if (cx >= h) {
      quad = 1;
      cx -= h;
    } else if (cy >= h) {
      quad = 2;
      cy -= h;
    } else {
      quad = 3;
      const nx = z - h;
      const ny = h - 1 - cx;
      cx = nx;
      cy = ny;
      cup = !cup;
    }
    morton = morton << 2 | quad;
  }
  return morton;
}
function mortonToCorners(morton, resolution) {
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  const mortonNum = Number(morton);
  for (let r = resolution - 1; r >= 0; r--) {
    const quad = mortonNum >>> r * 2 & 3;
    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;
    if (quad === 0) {
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (quad === 1) {
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (quad === 2) {
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
  }
  return [
    [ax, ay],
    [bx, by],
    [cx, cy]
  ];
}
function cellToParent(id, targetResolution) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  const targetRes = targetResolution ?? resolution - 1;
  validateResolution(targetRes);
  if (targetRes > resolution) {
    throw new RangeError(
      `Target resolution ${targetRes} must be <= current resolution ${resolution}`
    );
  }
  if ((hi & 2097152) !== 0) {
    return packTriHexId(
      face,
      targetRes,
      (id & BIT_LAYOUT.MORTON_MASK) >> BigInt((resolution - targetRes) * 2)
    );
  }
  const lo = Number(id & LOW32_MASK2);
  return PRIMAL_PREFIX[face * 16 + targetRes] | BigInt(lo >>> (resolution - targetRes) * 2);
}
function cellToChildrenRange(id, targetResolution) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  validateResolution(targetResolution);
  if (targetResolution < resolution) {
    throw new RangeError(
      `Target resolution ${targetResolution} must be >= current resolution ${resolution}`
    );
  }
  const delta2 = (targetResolution - resolution) * 2;
  if ((hi & 2097152) !== 0) {
    const shift = BigInt(delta2);
    const startMorton2 = (id & BIT_LAYOUT.MORTON_MASK) << shift;
    const endMorton2 = startMorton2 + (1n << shift) - 1n;
    return {
      start: packTriHexId(face, targetResolution, startMorton2),
      end: packTriHexId(face, targetResolution, endMorton2)
    };
  }
  const lo = Number(id & LOW32_MASK2);
  const prefix = PRIMAL_PREFIX[face * 16 + targetResolution];
  const startMorton = lo << delta2;
  const endMorton = startMorton + ((1 << delta2) - 1);
  return {
    start: prefix | BigInt(startMorton),
    end: prefix | BigInt(endMorton)
  };
}
function cellToChildren(id, targetResolution) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  const targetRes = targetResolution ?? resolution + 1;
  validateResolution(targetRes);
  if (targetRes < resolution) {
    throw new RangeError(
      `Target resolution ${targetRes} must be >= current resolution ${resolution}`
    );
  }
  if ((hi & 2097152) !== 0) {
    const range = cellToChildrenRange(id, targetRes);
    const count2 = Number(range.end - range.start + 1n);
    const children2 = new Array(count2);
    let childId = range.start;
    for (let i = 0; i < count2; i++) {
      children2[i] = childId++;
    }
    return children2;
  }
  const delta2 = (targetRes - resolution) * 2;
  const count = 1 << delta2;
  const lo = Number(id & LOW32_MASK2);
  const prefix = PRIMAL_PREFIX[face * 16 + targetRes];
  const base = lo << delta2;
  const children = new Array(count);
  for (let i = 0; i < count; i++) {
    children[i] = prefix | BigInt(base + i);
  }
  return children;
}
function cellToLatLng(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK2);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  if ((hi & 2097152) !== 0) {
    const I = (hi & 1023) << 6 | lo >>> 26;
    const J = lo >>> 10 & 65535;
    const N = 1 << resolution;
    return inverseProjectFromFace(face, I / N, J / N);
  }
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  for (let r = resolution - 1; r >= 0; r--) {
    const quad = lo >>> r * 2 & 3;
    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;
    if (quad === 0) {
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (quad === 1) {
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (quad === 2) {
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
  }
  return inverseProjectFromFace(face, (ax + bx + cx) / 3, (ay + by + cy) / 3);
}
function cellToBoundary(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const lo = Number(id & LOW32_MASK2);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  let ax = 0;
  let ay = 0;
  let bx = 1;
  let by = 0;
  let cx = 0;
  let cy = 1;
  for (let r = resolution - 1; r >= 0; r--) {
    const quad = lo >>> r * 2 & 3;
    const mabx = (ax + bx) * 0.5;
    const maby = (ay + by) * 0.5;
    const mbcx = (bx + cx) * 0.5;
    const mbcy = (by + cy) * 0.5;
    const mcax = (cx + ax) * 0.5;
    const mcay = (cy + ay) * 0.5;
    if (quad === 0) {
      bx = mabx;
      by = maby;
      cx = mcax;
      cy = mcay;
    } else if (quad === 1) {
      ax = mabx;
      ay = maby;
      cx = mbcx;
      cy = mbcy;
    } else if (quad === 2) {
      ax = mcax;
      ay = mcay;
      bx = mbcx;
      by = mbcy;
    } else {
      ax = mabx;
      ay = maby;
      bx = mbcx;
      by = mbcy;
      cx = mcax;
      cy = mcay;
    }
  }
  return [
    inverseProjectFromFace(face, ax, ay),
    inverseProjectFromFace(face, bx, by),
    inverseProjectFromFace(face, cx, cy)
  ];
}
var getCellBoundary = cellToBoundary;

// src/adjacency.ts
var LOW32_MASK3 = 0xffffffffn;
var MAX_CELL_RING_RADIUS = 15;
function getCellNeighbors(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  const face = hi >>> 26 & 31;
  const resolution = hi >>> 22 & 15;
  if (resolution === 0) {
    const [n0] = FACE_EDGE_NEIGHBORS[face][0];
    const [n1] = FACE_EDGE_NEIGHBORS[face][1];
    const [n2] = FACE_EDGE_NEIGHBORS[face][2];
    return [packTriHexId(n0, 0, 0n), packTriHexId(n1, 0, 0n), packTriHexId(n2, 0, 0n)];
  }
  const N = 1 << resolution;
  const g = mortonToGridInt(id & LOW32_MASK3, resolution);
  const { ax, ay, bx, by, cx, cy, up } = g;
  const nUp = !up;
  const nRem = nUp ? 1 : 2;
  const facePrefix = PRIMAL_PREFIX[face * 16 + resolution];
  const neighborForEdge = (p1x, p1y, p2x, p2y, oppx, oppy) => {
    const onB0 = p1y === 0 && p2y === 0;
    const onB1 = p1x + p1y === N && p2x + p2y === N;
    const onB2 = p1x === 0 && p2x === 0;
    if (onB0 || onB1 || onB2) {
      const faceEdge = onB0 ? 0 : onB1 ? 1 : 2;
      const [nFace, nEdge] = FACE_EDGE_NEIGHBORS[face][faceEdge];
      const midU = (p1x + p2x) / (2 * N);
      const midV = (p1y + p2y) / (2 * N);
      let t = 0;
      if (faceEdge === 0) {
        t = midU;
      } else if (faceEdge === 1) {
        t = midV;
      } else {
        t = 1 - midV;
      }
      const nT = 1 - t;
      let nU = 0;
      let nV = 0;
      if (nEdge === 0) {
        nU = nT;
        nV = 0;
      } else if (nEdge === 1) {
        nU = 1 - nT;
        nV = nT;
      } else {
        nU = 0;
        nV = 1 - nT;
      }
      const eps = 1e-5 / N;
      const stepU = nU + (1 / 3 - nU) * eps;
      const stepV = nV + (1 / 3 - nV) * eps;
      const nMorton = barycentricToMortonInt(stepU, stepV, resolution);
      return PRIMAL_PREFIX[nFace * 16 + resolution] | BigInt(nMorton);
    }
    const sumU = 2 * (p1x + p2x) - oppx;
    const sumV = 2 * (p1y + p2y) - oppy;
    const nx = (sumU - nRem) / 3;
    const ny = (sumV - nRem) / 3;
    return facePrefix | BigInt(gridToMortonInt(nx, ny, nUp, resolution));
  };
  return [
    neighborForEdge(ax, ay, bx, by, cx, cy),
    neighborForEdge(bx, by, cx, cy, ax, ay),
    neighborForEdge(cx, cy, ax, ay, bx, by)
  ];
}
function cellDisk(originId, radius) {
  validateCellId(originId);
  validateRadius(radius, MAX_CELL_RING_RADIUS);
  if (radius === 0) return [originId];
  if (radius === 1) {
    const [n0, n1, n2] = getCellNeighbors(originId);
    return [originId, n0, n1, n2];
  }
  const hi = Number(originId >> 32n);
  const resolution = hi >>> 22 & 15;
  if (resolution > 0 && (hi & 2097152) === 0) {
    const face = hi >>> 26 & 31;
    const N = 1 << resolution;
    const g = mortonToGridInt(originId & LOW32_MASK3, resolution);
    const x0 = g.x;
    const y0 = g.y;
    const z0 = x0 + y0 + (g.up ? 0 : 1);
    if (x0 >= radius && y0 >= radius && N - 1 - z0 >= radius) {
      const facePrefix = PRIMAL_PREFIX[face * 16 + resolution];
      const total = 1 + 3 * radius * (radius + 1) / 2;
      const cells2 = new Array(total);
      cells2[0] = originId;
      const ringCursor = new Int32Array(radius + 1);
      let start = 1;
      for (let d = 1; d <= radius; d++) {
        ringCursor[d] = start;
        start += 3 * d;
      }
      for (let dx = -radius; dx <= radius; dx++) {
        const adx = dx < 0 ? -dx : dx;
        const x = x0 + dx;
        const maxDy = radius - adx;
        for (let dy = -maxDy; dy <= maxDy; dy++) {
          const ady = dy < 0 ? -dy : dy;
          const y = y0 + dy;
          const baseDist = adx + ady;
          const dzUp = x + y - z0;
          const dUp = baseDist + (dzUp < 0 ? -dzUp : dzUp);
          if (dUp > 0 && dUp <= radius) {
            cells2[ringCursor[dUp]++] = facePrefix | BigInt(gridToMortonInt(x, y, true, resolution));
          }
          const dzDn = x + y + 1 - z0;
          const dDn = baseDist + (dzDn < 0 ? -dzDn : dzDn);
          if (dDn > 0 && dDn <= radius) {
            cells2[ringCursor[dDn]++] = facePrefix | BigInt(gridToMortonInt(x, y, false, resolution));
          }
        }
      }
      return cells2;
    }
  }
  const visited = /* @__PURE__ */ new Set([originId]);
  let frontier = [originId];
  const cells = [originId];
  for (let distance = 1; distance <= radius; distance++) {
    const next = [];
    for (const cell of frontier) {
      for (const neighbour of getCellNeighbors(cell)) {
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
var getCellDisk = cellDisk;

// src/hex-dual.ts
var LOW32_MASK4 = 0xffffffffn;
var RAD2DEG2 = 180 / Math.PI;
var TWO_PI = Math.PI * 2;
var _vBuf = new Float64Array(21);
var _ccBuf = new Float64Array(18);
var _angBuf = new Float64Array(6);
function computeCircumcenterInto(vBuf, iA, iB, iC, out, outIdx) {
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
var MAX_HEX_RING_RADIUS = 15;
var I_SHIFT = 26n;
var J_SHIFT = 10n;
var COORD_MASK = 0xffffn;
function packDualCellId(face, resolution, I, J) {
  return DUAL_PREFIX[face * 16 + resolution] | BigInt(I & 65535) << I_SHIFT | BigInt((J & 65535) << 10);
}
function isDualCellId(id) {
  return (id >> 53n & 1n) === 1n;
}
function isPrimalCellId(id) {
  return !isDualCellId(id);
}
function unpackDualCellId(id) {
  return {
    face: Number(id >> BIT_LAYOUT.FACE_SHIFT & 0x1fn),
    resolution: Number(id >> BIT_LAYOUT.RES_SHIFT & 0x0fn),
    I: Number(id >> I_SHIFT & COORD_MASK),
    J: Number(id >> J_SHIFT & COORD_MASK)
  };
}
function getCanonicalVertex(face, resolution, I, J) {
  const N = 1 << resolution;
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
  return { face, I, J, isCorner: false };
}
function getResolutionDualCells(resolution) {
  const N = 1 << resolution;
  const cells = [];
  const seen = /* @__PURE__ */ new Set();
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
function sphericalCircumcenter(vA, vB, vC) {
  const e1 = [vB[0] - vA[0], vB[1] - vA[1], vB[2] - vA[2]];
  const e2 = [vC[0] - vA[0], vC[1] - vA[1], vC[2] - vA[2]];
  const cross = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0]
  ];
  const len = Math.hypot(cross[0], cross[1], cross[2]);
  if (len < 1e-15) {
    return [vA[0], vA[1], vA[2]];
  }
  let cc = [cross[0] / len, cross[1] / len, cross[2] / len];
  if (dotProduct(cc, vA) < 0) {
    cc = [-cc[0], -cc[1], -cc[2]];
  }
  return cc;
}
function vKey(v) {
  return `${v[0].toFixed(8)},${v[1].toFixed(8)},${v[2].toFixed(8)}`;
}
function getFaceTrianglesTouching(N, I, J) {
  const tris = [];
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
function getCircumcentersForVertex(face, resolution, I, J) {
  const N = 1 << resolution;
  const invN = 1 / N;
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
      sphericalCircumcenter(p0, p6, p1)
    ];
  }
  const isC0 = I === 0 && J === 0;
  const isC1 = I === N && J === 0;
  const isC2 = I === 0 && J === N;
  const circumcenters = [];
  const seen = /* @__PURE__ */ new Set();
  const addCircumcenter = (f, u, v) => {
    const { morton } = barycentricToMorton(u, v, resolution);
    const corners = mortonToCorners(morton, resolution);
    const v3D = corners.map(([cu, cv]) => {
      const geo = inverseProjectFromFace(f, cu, cv);
      return geoToVector3D(geo.lat, geo.lng);
    });
    const cc = sphericalCircumcenter(v3D[0], v3D[1], v3D[2]);
    const key = vKey(cc);
    if (!seen.has(key)) {
      seen.add(key);
      circumcenters.push(cc);
    }
  };
  if (isC0 || isC1 || isC2) {
    const icoV = isC0 ? ICOSAHEDRON_FACES[face][0] : isC1 ? ICOSAHEDRON_FACES[face][1] : ICOSAHEDRON_FACES[face][2];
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
function getNeighborVertices(face, resolution, I, J) {
  const N = 1 << resolution;
  const isC0 = I === 0 && J === 0;
  const isC1 = I === N && J === 0;
  const isC2 = I === 0 && J === N;
  if (isC0 || isC1 || isC2) {
    const icoV = isC0 ? ICOSAHEDRON_FACES[face][0] : isC1 ? ICOSAHEDRON_FACES[face][1] : ICOSAHEDRON_FACES[face][2];
    const meetingFaces = VERTEX_FACES[icoV];
    const neighbors = [];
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
    const neighbors = [];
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
    const neighbors = [];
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
    const neighbors = [];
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
  return [
    getCanonicalVertex(face, resolution, I + 1, J),
    getCanonicalVertex(face, resolution, I, J + 1),
    getCanonicalVertex(face, resolution, I - 1, J + 1),
    getCanonicalVertex(face, resolution, I - 1, J),
    getCanonicalVertex(face, resolution, I, J - 1),
    getCanonicalVertex(face, resolution, I + 1, J - 1)
  ];
}
function orderCyclic(center, points) {
  const ref = Math.abs(center[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const d = dotProduct(ref, center);
  const u = [ref[0] - d * center[0], ref[1] - d * center[1], ref[2] - d * center[2]];
  const uLen = Math.hypot(u[0], u[1], u[2]);
  const uAxis = [u[0] / uLen, u[1] / uLen, u[2] / uLen];
  const vAxis = [
    center[1] * uAxis[2] - center[2] * uAxis[1],
    center[2] * uAxis[0] - center[0] * uAxis[2],
    center[0] * uAxis[1] - center[1] * uAxis[0]
  ];
  const scored = points.map((pt) => {
    const x = dotProduct(pt, uAxis);
    const y = dotProduct(pt, vAxis);
    return { pt, angle: Math.atan2(y, x) };
  });
  scored.sort((a, b) => a.angle - b.angle);
  return scored.map((s) => s.pt);
}
function resolveCanonicalDualVertex(id) {
  validateCellId(id);
  let face;
  let resolution;
  let I;
  let J;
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
function dualCellToLatLng(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  if ((hi & 2097152) !== 0) {
    const lo = Number(id & LOW32_MASK4);
    const face = hi >>> 26 & 31;
    const resolution = hi >>> 22 & 15;
    const I = (hi & 1023) << 6 | lo >>> 26;
    const J = lo >>> 10 & 65535;
    const N2 = 1 << resolution;
    return inverseProjectFromFace(face, I / N2, J / N2);
  }
  const can = resolveCanonicalDualVertex(id);
  const N = 1 << can.resolution;
  return inverseProjectFromFace(can.face, can.I / N, can.J / N);
}
function getHexDual(id) {
  const can = resolveCanonicalDualVertex(id);
  const canonicalDualId = packDualCellId(can.face, can.resolution, can.I, can.J);
  const N = 1 << can.resolution;
  const centerGeo = inverseProjectFromFace(can.face, can.I / N, can.J / N);
  const boundary = getHexDualBoundary(canonicalDualId);
  const neighborIds = getHexNeighbors(canonicalDualId);
  const isPentagon2 = boundary.length === 5;
  return {
    id: canonicalDualId,
    center: centerGeo,
    boundary,
    neighbors: neighborIds,
    isPentagon: isPentagon2,
    degree: isPentagon2 ? 5 : 6
  };
}
function getHexNeighbors(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  if ((hi & 2097152) !== 0) {
    const lo = Number(id & LOW32_MASK4);
    const face = hi >>> 26 & 31;
    const resolution = hi >>> 22 & 15;
    const I = (hi & 1023) << 6 | lo >>> 26;
    const J = lo >>> 10 & 65535;
    const N = 1 << resolution;
    if (I > 1 && J > 1 && I + J < N - 1) {
      const prefix = DUAL_PREFIX[face * 16 + resolution];
      return [
        prefix | BigInt(I + 1) << I_SHIFT | BigInt(J << 10),
        prefix | BigInt(I) << I_SHIFT | BigInt(J + 1 << 10),
        prefix | BigInt(I - 1) << I_SHIFT | BigInt(J + 1 << 10),
        prefix | BigInt(I - 1) << I_SHIFT | BigInt(J << 10),
        prefix | BigInt(I) << I_SHIFT | BigInt(J - 1 << 10),
        prefix | BigInt(I + 1) << I_SHIFT | BigInt(J - 1 << 10)
      ];
    }
  }
  const can = resolveCanonicalDualVertex(id);
  const neighborVerts = getNeighborVertices(can.face, can.resolution, can.I, can.J);
  const out = new Array(neighborVerts.length);
  for (let i = 0; i < neighborVerts.length; i++) {
    const nv = neighborVerts[i];
    out[i] = packDualCellId(nv.face, can.resolution, nv.I, nv.J);
  }
  return out;
}
function getHexDualBoundary(id) {
  validateCellId(id);
  const hi = Number(id >> 32n);
  if ((hi & 2097152) !== 0) {
    const lo = Number(id & LOW32_MASK4);
    const face = hi >>> 26 & 31;
    const resolution = hi >>> 22 & 15;
    const I = (hi & 1023) << 6 | lo >>> 26;
    const J = lo >>> 10 & 65535;
    const N2 = 1 << resolution;
    if (I > 0 && J > 0 && I + J < N2) {
      const invN = 1 / N2;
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
      let ux;
      let uy;
      let uz;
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
      const out2 = new Array(6);
      let idx = minIdx;
      for (let k = 0; k < 6; k++) {
        const o = idx * 3;
        const pz = _ccBuf[o + 2];
        const czClamped = pz < -1 ? -1 : pz > 1 ? 1 : pz;
        out2[k] = {
          lat: Math.asin(czClamped) * RAD2DEG2,
          lng: Math.atan2(_ccBuf[o + 1], _ccBuf[o]) * RAD2DEG2
        };
        idx = (idx + step) % 6;
      }
      return out2;
    }
  }
  const can = resolveCanonicalDualVertex(id);
  const N = 1 << can.resolution;
  const center3D = can.I > 0 && can.J > 0 && can.I + can.J < N ? faceBarycentricToVector3D(can.face, can.I / N, can.J / N) : (() => {
    const g = inverseProjectFromFace(can.face, can.I / N, can.J / N);
    return geoToVector3D(g.lat, g.lng);
  })();
  const circumcenters = getCircumcentersForVertex(can.face, can.resolution, can.I, can.J);
  const ordered3D = orderCyclic(center3D, circumcenters);
  const out = new Array(ordered3D.length);
  for (let i = 0; i < ordered3D.length; i++) {
    out[i] = vector3DToGeo(ordered3D[i]);
  }
  return out;
}
var HEX_DIR_I = [1, 0, -1, -1, 0, 1];
var HEX_DIR_J = [0, 1, 1, 0, -1, -1];
function hexRing(originId, radius) {
  validateCellId(originId);
  validateRadius(radius, MAX_HEX_RING_RADIUS);
  const can = resolveCanonicalDualVertex(originId);
  const rootId = packDualCellId(can.face, can.resolution, can.I, can.J);
  if (radius === 0) return [rootId];
  const N = 1 << can.resolution;
  if (can.I > radius && can.J > radius && can.I + can.J < N - radius) {
    const total = 1 + 3 * radius * (radius + 1);
    const cells2 = new Array(total);
    cells2[0] = rootId;
    let idx = 1;
    for (let ring = 1; ring <= radius; ring++) {
      let curI = can.I + HEX_DIR_I[4] * ring;
      let curJ = can.J + HEX_DIR_J[4] * ring;
      for (let side = 0; side < 6; side++) {
        const stepI = HEX_DIR_I[side];
        const stepJ = HEX_DIR_J[side];
        for (let step = 0; step < ring; step++) {
          cells2[idx++] = packDualCellId(can.face, can.resolution, curI, curJ);
          curI += stepI;
          curJ += stepJ;
        }
      }
    }
    return cells2;
  }
  const visited = /* @__PURE__ */ new Set([rootId]);
  let frontier = [rootId];
  const cells = [rootId];
  for (let distance = 1; distance <= radius; distance++) {
    const next = [];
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
var getDualNeighbors = getHexNeighbors;
var getDualDisk = hexRing;
var getDualBoundary = getHexDualBoundary;
function isPentagon(id) {
  if (!isDualCellId(id)) return false;
  validateCellId(id);
  const { face, resolution, I, J } = unpackDualCellId(id);
  const can = getCanonicalVertex(face, resolution, I, J);
  return can.isCorner;
}
function getPentagonCells(resolution) {
  validateResolution(resolution);
  const N = 1 << resolution;
  const pentagons = [];
  const seen = /* @__PURE__ */ new Set();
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
function getCellResolution(id) {
  validateCellId(id);
  return Number(id >> BIT_LAYOUT.RES_SHIFT & 0x0fn);
}
function getCellFace(id) {
  validateCellId(id);
  return Number(id >> BIT_LAYOUT.FACE_SHIFT & 0x1fn);
}
function latLngToDualCell(lat, lng, resolution) {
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
  let c0i;
  let c0j;
  let c1i;
  let c1j;
  let c2i;
  let c2j;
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
    return DUAL_PREFIX[face * 16 + resolution] | BigInt(bestI) << I_SHIFT | BigInt(bestJ << 10);
  }
  const can = getCanonicalVertex(face, resolution, bestI, bestJ);
  return packDualCellId(can.face, resolution, can.I, can.J);
}
function primalToDualCells(id) {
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
function dualToPrimalCells(id) {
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
  const triangles = [];
  const seen = /* @__PURE__ */ new Set();
  const addPrimalCell = (f, u, v) => {
    const { morton } = barycentricToMorton(u, v, resolution);
    const cellId = packTriHexId(f, resolution, morton);
    const key = cellId.toString();
    if (!seen.has(key)) {
      seen.add(key);
      triangles.push(cellId);
    }
  };
  if (isC0 || isC1 || isC2) {
    const icoV = isC0 ? ICOSAHEDRON_FACES[can.face][0] : isC1 ? ICOSAHEDRON_FACES[can.face][1] : ICOSAHEDRON_FACES[can.face][2];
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

// src/analytics/components.ts
function resolveMode(cells, mode) {
  const effectiveMode = mode ?? (isDualCellId(cells[0]) ? "hexDual" : "triangle");
  if (effectiveMode === "hexDual") {
    if (!isDualCellId(cells[0])) {
      throw new TypeError(
        `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
      );
    }
  } else if (!isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }
  return effectiveMode;
}
function compareBigInt(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function connectedComponents(cells, options = {}) {
  if (!Array.isArray(cells)) {
    throw new TypeError("connectedComponents expects an array of TriHexId values");
  }
  if (cells.length === 0) {
    return [];
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  validateSameResolution(cells);
  const mode = resolveMode(cells, options.mode);
  const unique = [];
  const indexOf = /* @__PURE__ */ new Map();
  for (const id of cells) {
    if (!indexOf.has(id)) {
      indexOf.set(id, unique.length);
      unique.push(id);
    }
  }
  const n = unique.length;
  const parent = new Int32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) {
      parent[ra] = rb;
    } else if (rank[ra] > rank[rb]) {
      parent[rb] = ra;
    } else {
      parent[rb] = ra;
      rank[ra]++;
    }
  };
  for (let i = 0; i < n; i++) {
    const neighbors = mode === "hexDual" ? getHexNeighbors(unique[i]) : getCellNeighbors(unique[i]);
    for (const nb of neighbors) {
      const j = indexOf.get(nb);
      if (j !== void 0) {
        union(i, j);
      }
    }
  }
  const groups = /* @__PURE__ */ new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let list = groups.get(root);
    if (!list) {
      list = [];
      groups.set(root, list);
    }
    list.push(unique[i]);
  }
  const components = Array.from(groups.values());
  for (const comp of components) {
    comp.sort(compareBigInt);
  }
  if (options.sortBy === "size") {
    components.sort((a, b) => b.length - a.length || compareBigInt(a[0], b[0]));
  } else {
    components.sort((a, b) => compareBigInt(a[0], b[0]));
  }
  return components;
}
function latticeDBSCAN(points, options) {
  if (!Array.isArray(points)) {
    throw new TypeError("latticeDBSCAN expects an array of LatticePoint objects");
  }
  if (typeof options.minPts !== "number" || !Number.isFinite(options.minPts) || options.minPts <= 0) {
    throw new RangeError(`minPts must be a finite positive number. Received ${options.minPts}`);
  }
  if (points.length === 0) {
    return { clusters: [], noise: [] };
  }
  const weightByCell = /* @__PURE__ */ new Map();
  const sampleIds = [];
  for (const pt of points) {
    validateCellId(pt.cell);
    const w = pt.weight ?? 1;
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) {
      throw new RangeError(`Point weight must be a finite non-negative number. Received ${w}`);
    }
    if (!weightByCell.has(pt.cell)) {
      sampleIds.push(pt.cell);
      weightByCell.set(pt.cell, w);
    } else {
      weightByCell.set(pt.cell, weightByCell.get(pt.cell) + w);
    }
  }
  validateHomogeneousType(sampleIds);
  validateSameResolution(sampleIds);
  const mode = resolveMode(sampleIds, options.mode);
  const maxRadius = mode === "hexDual" ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(options.k, maxRadius);
  const sortedCells = sampleIds.sort(compareBigInt);
  const neighborsCache = /* @__PURE__ */ new Map();
  const densityCache = /* @__PURE__ */ new Map();
  const getOccupiedNeighbors = (cell) => {
    const cached = neighborsCache.get(cell);
    if (cached !== void 0) {
      return { occupied: cached, weightSum: densityCache.get(cell) };
    }
    const disk = mode === "hexDual" ? hexRing(cell, options.k) : cellDisk(cell, options.k);
    const occupied = [];
    let weightSum = 0;
    for (const candidate of disk) {
      const w = weightByCell.get(candidate);
      if (w !== void 0) {
        occupied.push(candidate);
        weightSum += w;
      }
    }
    neighborsCache.set(cell, occupied);
    densityCache.set(cell, weightSum);
    return { occupied, weightSum };
  };
  const visited = /* @__PURE__ */ new Set();
  const assigned = /* @__PURE__ */ new Set();
  const clusters = [];
  for (const cell of sortedCells) {
    if (visited.has(cell)) continue;
    visited.add(cell);
    const { occupied, weightSum } = getOccupiedNeighbors(cell);
    if (weightSum < options.minPts) {
      continue;
    }
    const cluster = [cell];
    assigned.add(cell);
    const queue = [...occupied];
    const inQueue = new Set(occupied);
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      if (!visited.has(curr)) {
        visited.add(curr);
        const nbInfo = getOccupiedNeighbors(curr);
        if (nbInfo.weightSum >= options.minPts) {
          for (const next of nbInfo.occupied) {
            if (!inQueue.has(next)) {
              inQueue.add(next);
              queue.push(next);
            }
          }
        }
      }
      if (!assigned.has(curr)) {
        assigned.add(curr);
        cluster.push(curr);
      }
    }
    cluster.sort(compareBigInt);
    clusters.push(cluster);
  }
  const noise = sortedCells.filter((c) => !assigned.has(c));
  clusters.sort((a, b) => compareBigInt(a[0], b[0]));
  return { clusters, noise };
}

// src/analytics/hull.ts
var EPS = 1e-12;
function cross2D(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}
function cellsToConvexHull(cells, options = {}) {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError("cellsToConvexHull requires a non-empty array of TriHexId values");
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  const source = options.source ?? "boundaries";
  if (source !== "centers" && source !== "boundaries") {
    throw new TypeError(`Unsupported hull source "${String(source)}"`);
  }
  const mode = options.mode ?? (isDualCellId(cells[0]) ? "hexDual" : "triangle");
  if (mode === "hexDual" && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === "triangle" && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }
  const vectors = [];
  const seen = /* @__PURE__ */ new Set();
  const addVec = (lat, lng) => {
    const v = geoToVector3D(lat, lng);
    const key = `${Math.round(v[0] * 1e9)},${Math.round(v[1] * 1e9)},${Math.round(v[2] * 1e9)}`;
    if (!seen.has(key)) {
      seen.add(key);
      vectors.push(v);
    }
  };
  for (const id of cells) {
    if (source === "centers") {
      const c = mode === "hexDual" ? getHexDual(id).center : cellToLatLng(id);
      addVec(c.lat, c.lng);
    } else {
      const boundary = mode === "hexDual" ? getHexDualBoundary(id) : cellToBoundary(id);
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
      "cellsToConvexHull requires points strictly contained within an open hemisphere"
    );
  }
  const mean = [sx / sLen, sy / sLen, sz / sLen];
  for (const v of vectors) {
    if (dotProduct(v, mean) <= EPS) {
      throw new RangeError(
        "cellsToConvexHull requires points strictly contained within an open hemisphere"
      );
    }
  }
  const ref = Math.abs(mean[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = normalize(crossProduct(ref, mean));
  const e2 = crossProduct(mean, e1);
  const projected = vectors.map((v) => {
    const z = dotProduct(v, mean);
    return {
      x: dotProduct(v, e1) / z,
      y: dotProduct(v, e2) / z,
      vec: v
    };
  });
  projected.sort((a, b) => a.x - b.x || a.y - b.y);
  const lower = [];
  for (const p of projected) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= EPS) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = projected.length - 1; i >= 0; i--) {
    const p = projected[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= EPS) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  if (hull.length < 3) {
    throw new RangeError("cellsToConvexHull points are collinear; polygon hull is degenerate");
  }
  const ring = hull.map((p) => {
    const g = vector3DToGeo(p.vec);
    return [g.lng, g.lat];
  });
  ring.push([ring[0][0], ring[0][1]]);
  return {
    type: "Polygon",
    coordinates: [ring]
  };
}

// src/grid-traversal.ts
var LOW32_MASK5 = 0xffffffffn;
function cellDiskDistances(originId, radius) {
  validateCellId(originId);
  validateRadius(radius, MAX_CELL_RING_RADIUS);
  const result = [[originId]];
  if (radius === 0) return result;
  const visited = /* @__PURE__ */ new Set([originId]);
  let frontier = [originId];
  for (let distance = 1; distance <= radius; distance++) {
    const next = [];
    for (const cell of frontier) {
      for (const neighbour of getCellNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    result.push(next);
    frontier = next;
  }
  return result;
}
function hexRingDistances(originId, radius) {
  validateCellId(originId);
  validateRadius(radius, MAX_HEX_RING_RADIUS);
  const can = resolveCanonicalDualVertex(originId);
  const rootId = packDualCellId(can.face, can.resolution, can.I, can.J);
  const result = [[rootId]];
  if (radius === 0) return result;
  const visited = /* @__PURE__ */ new Set([rootId]);
  let frontier = [rootId];
  for (let distance = 1; distance <= radius; distance++) {
    const next = [];
    for (const cell of frontier) {
      for (const neighbour of getHexNeighbors(cell)) {
        if (!visited.has(neighbour)) {
          visited.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    result.push(next);
    frontier = next;
  }
  return result;
}
function gridDistance(origin, destination, options) {
  validateCellId(origin);
  validateCellId(destination);
  validateHomogeneousType(origin, destination);
  validateSameResolution(origin, destination);
  if (origin === destination) {
    return 0;
  }
  const hiA = Number(origin >> 32n);
  const hiB = Number(destination >> 32n);
  const isDual = (hiA & 2097152) !== 0;
  const maxHops = options?.maxHops ?? 500;
  const faceA = hiA >>> 26 & 31;
  const faceB = hiB >>> 26 & 31;
  const res = hiA >>> 22 & 15;
  if (faceA === faceB && res > 0) {
    const loA = Number(origin & LOW32_MASK5);
    const loB = Number(destination & LOW32_MASK5);
    const N = 1 << res;
    if (isDual) {
      const aI = (hiA & 1023) << 6 | loA >>> 26;
      const aJ = loA >>> 10 & 65535;
      const bI = (hiB & 1023) << 6 | loB >>> 26;
      const bJ = loB >>> 10 & 65535;
      const eA = Math.min(aI, aJ, N - aI - aJ);
      const eB = Math.min(bI, bJ, N - bI - bJ);
      if (eA >= 1 && eB >= 1) {
        const dI = aI - bI;
        const dJ = aJ - bJ;
        const dFlat = Math.max(Math.abs(dI), Math.abs(dJ), Math.abs(dI + dJ));
        if (dFlat <= eA + eB && dFlat <= maxHops) {
          return dFlat;
        }
      }
    } else {
      const pa = mortonNumToXYUpPacked(loA, res);
      const pb = mortonNumToXYUpPacked(loB, res);
      const ax = pa >>> 16;
      const ay = pa >>> 1 & 32767;
      const az = ax + ay + (1 - (pa & 1));
      const bx = pb >>> 16;
      const by = pb >>> 1 & 32767;
      const bz = bx + by + (1 - (pb & 1));
      const eA = Math.min(ax, ay, N - 1 - az);
      const eB = Math.min(bx, by, N - 1 - bz);
      if (eA >= 1 && eB >= 1) {
        const dFlat = Math.abs(ax - bx) + Math.abs(ay - by) + Math.abs(az - bz);
        if (dFlat <= eA + eB && dFlat <= maxHops) {
          return dFlat;
        }
      }
    }
  }
  const getNeighbors = isDual ? getHexNeighbors : getCellNeighbors;
  const forwardDistances = /* @__PURE__ */ new Map([[origin, 0]]);
  const backwardDistances = /* @__PURE__ */ new Map([[destination, 0]]);
  let forwardFrontier = [origin];
  let backwardFrontier = [destination];
  let forwardLevel = 0;
  let backwardLevel = 0;
  while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
    if (forwardLevel + backwardLevel >= maxHops) {
      throw new RangeError(
        `Grid distance between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`
      );
    }
    if (forwardFrontier.length <= backwardFrontier.length) {
      forwardLevel++;
      const nextFrontier = [];
      for (const curr of forwardFrontier) {
        const d = forwardDistances.get(curr);
        for (const nbr of getNeighbors(curr)) {
          const backD = backwardDistances.get(nbr);
          if (backD !== void 0) {
            return d + 1 + backD;
          }
          if (!forwardDistances.has(nbr)) {
            forwardDistances.set(nbr, d + 1);
            nextFrontier.push(nbr);
          }
        }
      }
      forwardFrontier = nextFrontier;
    } else {
      backwardLevel++;
      const nextFrontier = [];
      for (const curr of backwardFrontier) {
        const d = backwardDistances.get(curr);
        for (const nbr of getNeighbors(curr)) {
          const fwdD = forwardDistances.get(nbr);
          if (fwdD !== void 0) {
            return fwdD + 1 + d;
          }
          if (!backwardDistances.has(nbr)) {
            backwardDistances.set(nbr, d + 1);
            nextFrontier.push(nbr);
          }
        }
      }
      backwardFrontier = nextFrontier;
    }
  }
  throw new RangeError(
    `No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`
  );
}
function gridPath(origin, destination, options) {
  validateCellId(origin);
  validateCellId(destination);
  validateHomogeneousType(origin, destination);
  validateSameResolution(origin, destination);
  if (origin === destination) {
    return [origin];
  }
  const isDual = isDualCellId(origin);
  const getNeighbors = isDual ? getHexNeighbors : getCellNeighbors;
  const maxHops = options?.maxHops ?? 500;
  const originKey = origin.toString();
  const destKey = destination.toString();
  const forwardParents = /* @__PURE__ */ new Map([[originKey, null]]);
  const backwardParents = /* @__PURE__ */ new Map([[destKey, null]]);
  let forwardFrontier = [origin];
  let backwardFrontier = [destination];
  let forwardLevel = 0;
  let backwardLevel = 0;
  let meetingNodeA = null;
  let meetingNodeB = null;
  searchLoop: while (forwardFrontier.length > 0 && backwardFrontier.length > 0) {
    if (forwardLevel + backwardLevel >= maxHops) {
      throw new RangeError(
        `Grid path between cell 0x${origin.toString(16)} and 0x${destination.toString(16)} exceeds maximum permitted search budget (${maxHops} hops)`
      );
    }
    if (forwardFrontier.length <= backwardFrontier.length) {
      forwardLevel++;
      const nextFrontier = [];
      for (const curr of forwardFrontier) {
        for (const nbr of getNeighbors(curr)) {
          const key = nbr.toString();
          if (backwardParents.has(key)) {
            meetingNodeA = curr;
            meetingNodeB = nbr;
            break searchLoop;
          }
          if (!forwardParents.has(key)) {
            forwardParents.set(key, curr);
            nextFrontier.push(nbr);
          }
        }
      }
      forwardFrontier = nextFrontier;
    } else {
      backwardLevel++;
      const nextFrontier = [];
      for (const curr of backwardFrontier) {
        for (const nbr of getNeighbors(curr)) {
          const key = nbr.toString();
          if (forwardParents.has(key)) {
            meetingNodeA = nbr;
            meetingNodeB = curr;
            break searchLoop;
          }
          if (!backwardParents.has(key)) {
            backwardParents.set(key, curr);
            nextFrontier.push(nbr);
          }
        }
      }
      backwardFrontier = nextFrontier;
    }
  }
  if (meetingNodeA === null || meetingNodeB === null) {
    throw new RangeError(
      `No grid path found between cell 0x${origin.toString(16)} and 0x${destination.toString(16)}`
    );
  }
  const pathForward = [];
  let currA = meetingNodeA;
  while (currA !== null) {
    pathForward.push(currA);
    currA = forwardParents.get(currA.toString()) ?? null;
  }
  pathForward.reverse();
  const pathBackward = [];
  let currB = meetingNodeB;
  while (currB !== null) {
    pathBackward.push(currB);
    currB = backwardParents.get(currB.toString()) ?? null;
  }
  return [...pathForward, ...pathBackward];
}

// src/spatial-metrics.ts
var EARTH_RADIUS_METERS2 = 63710088e-1;
var TOTAL_SPHERE_STERADIANS = 4 * Math.PI;
var ICOSAHEDRON_EDGE_ANGLE_RAD = Math.acos(1 / Math.sqrt(5));
function sphericalExcess(v1, v2, v3) {
  const u1 = normalize(v1);
  const u2 = normalize(v2);
  const u3 = normalize(v3);
  const cross = [
    u2[1] * u3[2] - u2[2] * u3[1],
    u2[2] * u3[0] - u2[0] * u3[2],
    u2[0] * u3[1] - u2[1] * u3[0]
  ];
  const num = u1[0] * cross[0] + u1[1] * cross[1] + u1[2] * cross[2];
  const dot12 = u1[0] * u2[0] + u1[1] * u2[1] + u1[2] * u2[2];
  const dot23 = u2[0] * u3[0] + u2[1] * u3[1] + u2[2] * u3[2];
  const dot31 = u3[0] * u1[0] + u3[1] * u1[1] + u3[2] * u1[2];
  const den = 1 + dot12 + dot23 + dot31;
  return 2 * Math.abs(Math.atan2(num, den));
}
function convertAreaFromSteradians(steradians, unit = "m2") {
  if (unit === "rads2") {
    return steradians;
  }
  const m2 = steradians * EARTH_RADIUS_METERS2 * EARTH_RADIUS_METERS2;
  if (unit === "km2") {
    return m2 / 1e6;
  }
  return m2;
}
function sphericalPolygonArea(coordinates, unit = "m2") {
  if (!Array.isArray(coordinates) || coordinates.length < 3) {
    return 0;
  }
  let coords = coordinates;
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  if (coordinates.length > 3 && Math.abs(first.lat - last.lat) < 1e-12 && Math.abs(first.lng - last.lng) < 1e-12) {
    coords = coordinates.slice(0, -1);
  }
  const n = coords.length;
  if (n < 3) {
    return 0;
  }
  const vectors = coords.map((c) => geoToVector3D(c.lat, c.lng));
  if (n === 3) {
    const excess2 = sphericalExcess(vectors[0], vectors[1], vectors[2]);
    return convertAreaFromSteradians(excess2, unit);
  }
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += vectors[i][0];
    cy += vectors[i][1];
    cz += vectors[i][2];
  }
  const centroid = normalize([cx, cy, cz]);
  let totalExcess = 0;
  for (let i = 0; i < n; i++) {
    const v1 = vectors[i];
    const v2 = vectors[(i + 1) % n];
    const cross = [
      v1[1] * v2[2] - v1[2] * v2[1],
      v1[2] * v2[0] - v1[0] * v2[2],
      v1[0] * v2[1] - v1[1] * v2[0]
    ];
    const num = centroid[0] * cross[0] + centroid[1] * cross[1] + centroid[2] * cross[2];
    const dot12 = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const dotC1 = centroid[0] * v1[0] + centroid[1] * v1[1] + centroid[2] * v1[2];
    const dotC2 = centroid[0] * v2[0] + centroid[1] * v2[1] + centroid[2] * v2[2];
    const den = 1 + dot12 + dotC1 + dotC2;
    totalExcess += 2 * Math.atan2(num, den);
  }
  const excess = Math.abs(totalExcess);
  return convertAreaFromSteradians(excess, unit);
}
function cellArea(id, unit = "m2") {
  validateCellId(id);
  const boundary = isDualCellId(id) ? getHexDualBoundary(id) : cellToBoundary(id);
  return sphericalPolygonArea(boundary, unit);
}
function cellPerimeter(id, unit = "m") {
  validateCellId(id);
  const boundary = isDualCellId(id) ? getHexDualBoundary(id) : cellToBoundary(id);
  const n = boundary.length;
  let totalMeters = 0;
  for (let i = 0; i < n; i++) {
    totalMeters += geodesicDistance(boundary[i], boundary[(i + 1) % n]);
  }
  return unit === "km" ? totalMeters / 1e3 : totalMeters;
}
function getResolutionAvgArea(resolution, mode = "triangle", unit = "m2") {
  validateResolution(resolution);
  const cellCount = mode === "hexDual" ? 10 * Math.pow(4, resolution) + 2 : 20 * Math.pow(4, resolution);
  const steradians = TOTAL_SPHERE_STERADIANS / cellCount;
  return convertAreaFromSteradians(steradians, unit);
}
function getResolutionAvgEdgeLength(resolution, unit = "m") {
  validateResolution(resolution);
  const edgeAngleRad = ICOSAHEDRON_EDGE_ANGLE_RAD / Math.pow(2, resolution);
  const lengthMeters = edgeAngleRad * EARTH_RADIUS_METERS2;
  return unit === "km" ? lengthMeters / 1e3 : lengthMeters;
}

// src/analytics/smoothing.ts
function smoothCellValues(values, options) {
  if (!(values instanceof Map)) {
    throw new TypeError("smoothCellValues expects a Map<TriHexId, number>");
  }
  if (values.size === 0) {
    return /* @__PURE__ */ new Map();
  }
  const cells = [];
  for (const [id, val] of values) {
    validateCellId(id);
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new RangeError(`Cell value must be a finite number. Received ${val}`);
    }
    cells.push(id);
  }
  validateHomogeneousType(cells);
  validateSameResolution(cells);
  const mode = options.mode ?? (isDualCellId(cells[0]) ? "hexDual" : "triangle");
  if (mode === "hexDual" && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === "triangle" && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }
  const maxRadius = mode === "hexDual" ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(options.k, maxRadius);
  const kernel = options.kernel ?? "gaussian";
  if (kernel !== "gaussian" && kernel !== "uniform" && kernel !== "idw") {
    throw new TypeError(`Unsupported smoothing kernel "${String(kernel)}"`);
  }
  const distanceUnit = options.distanceUnit ?? "hops";
  if (distanceUnit !== "hops" && distanceUnit !== "m") {
    throw new TypeError(`Unsupported distanceUnit "${String(distanceUnit)}"`);
  }
  const resolution = getCellResolution(cells[0]);
  const scale = distanceUnit === "m" ? getResolutionAvgEdgeLength(resolution, "m") : 1;
  const sigma = options.sigma ?? Math.max(1, options.k / 2) * scale;
  const power = options.power ?? 1;
  const normalize2 = options.normalize ?? true;
  if (typeof sigma !== "number" || !Number.isFinite(sigma) || sigma <= 0) {
    throw new RangeError(`sigma must be a finite positive number. Received ${sigma}`);
  }
  if (typeof power !== "number" || !Number.isFinite(power) || power <= 0) {
    throw new RangeError(`power must be a finite positive number. Received ${power}`);
  }
  const shellWeights = new Array(options.k + 1);
  for (let d = 0; d <= options.k; d++) {
    if (kernel === "uniform") {
      shellWeights[d] = 1;
    } else if (kernel === "gaussian") {
      const dist = d * scale;
      shellWeights[d] = Math.exp(-(dist * dist) / (2 * sigma * sigma));
    } else {
      shellWeights[d] = 1 / Math.pow(d + 1, power);
    }
  }
  const result = /* @__PURE__ */ new Map();
  for (const [cell, value] of values) {
    const shells = mode === "hexDual" ? hexRingDistances(cell, options.k) : cellDiskDistances(cell, options.k);
    let totalWeight = 1;
    if (normalize2) {
      totalWeight = 0;
      for (let d = 0; d < shells.length; d++) {
        totalWeight += shells[d].length * shellWeights[d];
      }
    }
    for (let d = 0; d < shells.length; d++) {
      const w = shellWeights[d] / totalWeight;
      const contrib = value * w;
      for (const target of shells[d]) {
        result.set(target, (result.get(target) ?? 0) + contrib);
      }
    }
  }
  return result;
}

// src/compaction.ts
function compactCells(cells) {
  if (!Array.isArray(cells) || cells.length === 0) {
    return [];
  }
  const uniqueCells = /* @__PURE__ */ new Set();
  for (const c of cells) {
    validateCellId(c);
    uniqueCells.add(c);
  }
  const allCellStrings = /* @__PURE__ */ new Set();
  for (const c of uniqueCells) {
    allCellStrings.add(c.toString());
  }
  const prunedCells = [];
  for (const c of uniqueCells) {
    const { resolution } = unpackTriHexId(c);
    let hasAncestor = false;
    for (let r = resolution - 1; r >= 0; r--) {
      const ancestor = cellToParent(c, r);
      if (allCellStrings.has(ancestor.toString())) {
        hasAncestor = true;
        break;
      }
    }
    if (!hasAncestor) {
      prunedCells.push(c);
    }
  }
  const resBuckets = /* @__PURE__ */ new Map();
  for (let r = 0; r <= BIT_LAYOUT.MAX_RESOLUTION; r++) {
    resBuckets.set(r, /* @__PURE__ */ new Set());
  }
  for (const c of prunedCells) {
    const { resolution } = unpackTriHexId(c);
    resBuckets.get(resolution).add(c.toString());
  }
  for (let r = BIT_LAYOUT.MAX_RESOLUTION; r >= 1; r--) {
    const currentBucket = resBuckets.get(r);
    if (currentBucket.size === 0) continue;
    const parentGroups = /* @__PURE__ */ new Map();
    for (const cellStr of currentBucket) {
      const cellId = BigInt(cellStr);
      const parentId = cellToParent(cellId, r - 1);
      const parentKey = parentId.toString();
      if (!parentGroups.has(parentKey)) {
        parentGroups.set(parentKey, []);
      }
      parentGroups.get(parentKey).push(cellStr);
    }
    for (const [parentKey, siblings] of parentGroups.entries()) {
      if (siblings.length === 4) {
        for (const s of siblings) {
          currentBucket.delete(s);
        }
        resBuckets.get(r - 1).add(parentKey);
      }
    }
  }
  const compacted = [];
  for (let r = 0; r <= BIT_LAYOUT.MAX_RESOLUTION; r++) {
    for (const cellStr of resBuckets.get(r)) {
      compacted.push(BigInt(cellStr));
    }
  }
  compacted.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return compacted;
}
function uncompactCells(cells, targetResolution) {
  validateResolution(targetResolution);
  if (!Array.isArray(cells) || cells.length === 0) {
    return [];
  }
  const uncompactedSet = /* @__PURE__ */ new Set();
  const uncompacted = [];
  for (const cell of cells) {
    validateCellId(cell);
    const { resolution } = unpackTriHexId(cell);
    if (resolution === targetResolution) {
      const key = cell.toString();
      if (!uncompactedSet.has(key)) {
        uncompactedSet.add(key);
        uncompacted.push(cell);
      }
    } else if (resolution < targetResolution) {
      const range = cellToChildrenRange(cell, targetResolution);
      for (let childId = range.start; childId <= range.end; childId++) {
        const key = childId.toString();
        if (!uncompactedSet.has(key)) {
          uncompactedSet.add(key);
          uncompacted.push(childId);
        }
      }
    } else {
      throw new RangeError(
        `Cannot uncompact cell at resolution ${resolution} to coarser target resolution ${targetResolution}`
      );
    }
  }
  uncompacted.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return uncompacted;
}

// src/network-metric.ts
var TopologyPartitionRegistry = class {
  partitions = /* @__PURE__ */ new Map();
  setCluster(id, clusterId) {
    if (!Number.isInteger(clusterId) || clusterId < 0 || clusterId > 4095) {
      throw new RangeError(
        `Topology cluster ID ${clusterId} is invalid. Must be an integer between 0 and 4095`
      );
    }
    this.partitions.set(id.toString(), clusterId);
  }
  getCluster(id) {
    return this.partitions.get(id.toString()) ?? 0;
  }
  isSamePartition(idA, idB) {
    return this.getCluster(idA) === this.getCluster(idB);
  }
  clear() {
    this.partitions.clear();
  }
  get size() {
    return this.partitions.size;
  }
};
var defaultTopologyRegistry = new TopologyPartitionRegistry();
function getTopologyCluster(id, registry = defaultTopologyRegistry) {
  return registry.getCluster(id);
}
function setTopologyCluster(id, clusterId, registry = defaultTopologyRegistry) {
  registry.setCluster(id, clusterId);
}
function withTopologyCluster(id, clusterId, registry = defaultTopologyRegistry) {
  registry.setCluster(id, clusterId);
  return id;
}
function isSameCluster(idA, idB, registry = defaultTopologyRegistry) {
  return registry.isSamePartition(idA, idB);
}
function effectiveDistance(idA, idB, params = {}, costMatrix, registry = defaultTopologyRegistry) {
  const alpha = params.alpha ?? 1;
  const beta = params.beta ?? 1;
  const coordA = cellToLatLng(idA);
  const coordB = cellToLatLng(idB);
  const geoDist = geodesicDistance(coordA, coordB);
  if (costMatrix) {
    const pairKey = `${idA.toString()}:${idB.toString()}`;
    const reverseKey = `${idB.toString()}:${idA.toString()}`;
    const cost = costMatrix.get(pairKey) ?? costMatrix.get(reverseKey);
    if (cost !== void 0) {
      return alpha * geoDist + beta * cost;
    }
  }
  const samePartition = isSameCluster(idA, idB, registry);
  const penalty = params.barrierPenaltyMeters ?? 3e3;
  const clusterPenalty = samePartition ? 0 : penalty;
  return alpha * geoDist + beta * clusterPenalty;
}

// src/rasterization.ts
function getResolutionCellRadius(resolution) {
  const boundedRes = Math.max(0, Math.min(BIT_LAYOUT.MAX_RESOLUTION, resolution));
  return 4041451 / (1 << boundedRes);
}
function isPointInRing(point, ring) {
  let inside = false;
  const n = ring.length;
  let pLng = point.lng;
  let crossesAntimeridian = false;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(ring[i].lng - ring[i + 1].lng) > 180) {
      crossesAntimeridian = true;
      break;
    }
  }
  const normRing = crossesAntimeridian ? ring.map((p) => ({ lat: p.lat, lng: p.lng < 0 ? p.lng + 360 : p.lng })) : ring;
  if (crossesAntimeridian && pLng < 0) {
    pLng += 360;
  }
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = normRing[i].lng;
    const yi = normRing[i].lat;
    const xj = normRing[j].lng;
    const yj = normRing[j].lat;
    const intersect = yi > point.lat !== yj > point.lat && pLng < (xj - xi) * (point.lat - yi) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
function isPointInPolygon(point, rings) {
  if (rings.length === 0 || rings[0].length < 3) return false;
  if (!isPointInRing(point, rings[0])) {
    return false;
  }
  for (let h = 1; h < rings.length; h++) {
    if (isPointInRing(point, rings[h])) {
      return false;
    }
  }
  return true;
}
function lineStringToCells(coordinates, resolution, topoCluster = 0) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    throw new TypeError("lineStringToCells requires an array of at least 2 GeoCoord waypoints");
  }
  validateResolution(resolution);
  for (const c of coordinates) {
    validateCoordinates(c.lat, c.lng);
  }
  const cellRadius = getResolutionCellRadius(resolution);
  const stepMeters = Math.max(2, cellRadius * 0.4);
  const result = [];
  let lastCell = null;
  for (let i = 0; i < coordinates.length - 1; i++) {
    const p1 = coordinates[i];
    const p2 = coordinates[i + 1];
    const dist = geodesicDistance(p1, p2);
    const steps = Math.max(1, Math.ceil(dist / stepMeters));
    const v1 = geoToVector3D(p1.lat, p1.lng);
    const v2 = geoToVector3D(p2.lat, p2.lng);
    for (let s = 0; s <= steps; s++) {
      if (s === 0 && i > 0) continue;
      const t = s / steps;
      const v = slerp(v1, v2, t);
      const proj = projectToFace(v);
      const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
      const cellId = packTriHexId(proj.face, resolution, morton);
      if (topoCluster !== 0) {
        defaultTopologyRegistry.setCluster(cellId, topoCluster);
      }
      if (lastCell === null || cellId !== lastCell) {
        result.push(cellId);
        lastCell = cellId;
      }
    }
  }
  return result;
}
function polygonToCells(polygonInput, resolution, options) {
  validateResolution(resolution);
  let rings;
  let topoCluster = 0;
  let mode = "intersects";
  let maxCells = 2e5;
  if (typeof options === "number") {
    topoCluster = options;
  } else if (options && typeof options === "object") {
    topoCluster = options.topoCluster ?? 0;
    mode = options.mode ?? "intersects";
    maxCells = options.maxCells ?? 2e5;
  }
  if (Array.isArray(polygonInput) && polygonInput.length > 0 && Array.isArray(polygonInput[0])) {
    rings = polygonInput;
  } else if (Array.isArray(polygonInput)) {
    rings = [polygonInput];
  } else {
    throw new TypeError("polygonToCells requires an array of GeoCoord or GeoCoord[][]");
  }
  if (rings.length === 0 || rings[0].length < 3) {
    throw new RangeError("polygonToCells requires a closed polygon of at least 3 vertices");
  }
  const closedRings = rings.map((ring) => {
    const closed = [...ring];
    const first = closed[0];
    const last = closed[closed.length - 1];
    if (first.lat !== last.lat || first.lng !== last.lng) {
      closed.push({ lat: first.lat, lng: first.lng });
    }
    return closed;
  });
  const outerRing = closedRings[0];
  let crossesAntimeridian = false;
  for (let i = 0; i < outerRing.length - 1; i++) {
    if (Math.abs(outerRing[i].lng - outerRing[i + 1].lng) > 180) {
      crossesAntimeridian = true;
      break;
    }
  }
  const normOuter = crossesAntimeridian ? outerRing.map((p) => ({ lat: p.lat, lng: p.lng < 0 ? p.lng + 360 : p.lng })) : outerRing;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of normOuter) {
    validateCoordinates(p.lat, crossesAntimeridian && p.lng > 180 ? p.lng - 360 : p.lng);
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const cellRadius = getResolutionCellRadius(resolution);
  const stepDegLat = cellRadius / 111320 * 0.7;
  const avgLat = (minLat + maxLat) * 0.5;
  const cosLat = Math.cos(avgLat * Math.PI / 180);
  const stepDegLng = cellRadius / (111320 * (cosLat === 0 ? 1 : Math.abs(cosLat))) * 0.7;
  const latSteps = Math.ceil((maxLat - minLat) / stepDegLat);
  const lngSteps = Math.ceil((maxLng - minLng) / stepDegLng);
  const estimatedOps = latSteps * lngSteps;
  if (estimatedOps > maxCells) {
    throw new RangeError(
      `polygonToCells: Polygon bounding box covers too many potential cells (${estimatedOps.toLocaleString()}) at resolution ${resolution}. Use a coarser resolution or partition the polygon.`
    );
  }
  const cellIdSet = /* @__PURE__ */ new Set();
  const results = [];
  for (let lat = minLat; lat <= maxLat; lat += stepDegLat) {
    for (let lng = minLng; lng <= maxLng; lng += stepDegLng) {
      const realLng = crossesAntimeridian && lng > 180 ? lng - 360 : lng;
      const pt = { lat, lng: realLng };
      const inside = isPointInPolygon(pt, closedRings);
      if (inside) {
        const v = geoToVector3D(pt.lat, pt.lng);
        const proj = projectToFace(v);
        const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
        const cellId = packTriHexId(proj.face, resolution, morton);
        const key = cellId.toString();
        if (!cellIdSet.has(key)) {
          cellIdSet.add(key);
          if (mode === "covers" || mode === "contains") {
            const boundary = cellToBoundary(cellId);
            const allVerticesInside = boundary.every((b) => isPointInPolygon(b, closedRings));
            if (allVerticesInside) {
              results.push(cellId);
            }
          } else {
            results.push(cellId);
          }
          if (topoCluster !== 0) {
            defaultTopologyRegistry.setCluster(cellId, topoCluster);
          }
        }
      }
    }
  }
  results.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return results;
}
function polygonToCellsHierarchical(polygonInput, resolution, options) {
  validateResolution(resolution);
  return polygonToCells(polygonInput, resolution, options);
}
function polygonToCompactedCells(polygonInput, resolution, options) {
  const cells = polygonToCellsHierarchical(polygonInput, resolution, options);
  return compactCells(cells);
}

// src/spherical.ts
function getRingSignedExcess(ring) {
  const n = ring.length - 1;
  if (n < 3) return 0;
  const vectors = [];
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
  const centroid = [cx / norm, cy / norm, cz / norm];
  let totalExcess = 0;
  for (let i = 0; i < n; i++) {
    const v1 = vectors[i];
    const v2 = vectors[(i + 1) % n];
    const cross = [
      v1[1] * v2[2] - v1[2] * v2[1],
      v1[2] * v2[0] - v1[0] * v2[2],
      v1[0] * v2[1] - v1[1] * v2[0]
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
function isPointInSphericalRing(point, ring) {
  return isVectorInSphericalRing(geoToVector3D(point.lat, point.lng), ring);
}
function isVectorInSphericalRing(P, ring) {
  let totalAngle = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    const A2 = geoToVector3D(ring[i].lat, ring[i].lng);
    const B2 = geoToVector3D(ring[i + 1].lat, ring[i + 1].lng);
    const crossX = A2[1] * B2[2] - A2[2] * B2[1];
    const crossY = A2[2] * B2[0] - A2[0] * B2[2];
    const crossZ = A2[0] * B2[1] - A2[1] * B2[0];
    const crossDotP = P[0] * crossX + P[1] * crossY + P[2] * crossZ;
    const dotAB = A2[0] * B2[0] + A2[1] * B2[1] + A2[2] * B2[2];
    const dotAP = A2[0] * P[0] + A2[1] * P[1] + A2[2] * P[2];
    const dotBP = B2[0] * P[0] + B2[1] * P[1] + B2[2] * P[2];
    totalAngle += Math.atan2(crossDotP, dotAB - dotAP * dotBP);
  }
  return Math.abs(totalAngle) > Math.PI;
}
function getHoleTestPoint(holeRing) {
  const A2 = geoToVector3D(holeRing[0].lat, holeRing[0].lng);
  const B2 = geoToVector3D(holeRing[1].lat, holeRing[1].lng);
  const M = normalize([A2[0] + B2[0], A2[1] + B2[1], A2[2] + B2[2]]);
  const T = [B2[0] - A2[0], B2[1] - A2[1], B2[2] - A2[2]];
  const inward = normalize(crossProduct(T, M));
  const testPt3D = normalize([
    M[0] + 1e-4 * inward[0],
    M[1] + 1e-4 * inward[1],
    M[2] + 1e-4 * inward[2]
  ]);
  return vector3DToGeo(testPt3D);
}
function getTurnAngle(prev, curr, cand) {
  const V = geoToVector3D(curr.lat, curr.lng);
  const P = geoToVector3D(prev.lat, prev.lng);
  const C = geoToVector3D(cand.lat, cand.lng);
  const tIn = [V[0] - P[0], V[1] - P[1], V[2] - P[2]];
  const tOut = [C[0] - V[0], C[1] - V[1], C[2] - V[2]];
  const u = normalize([
    tIn[0] - dotProduct(tIn, V) * V[0],
    tIn[1] - dotProduct(tIn, V) * V[1],
    tIn[2] - dotProduct(tIn, V) * V[2]
  ]);
  const w = normalize([
    tOut[0] - dotProduct(tOut, V) * V[0],
    tOut[1] - dotProduct(tOut, V) * V[1],
    tOut[2] - dotProduct(tOut, V) * V[2]
  ]);
  const uPerp = crossProduct(V, u);
  const x = dotProduct(w, u);
  const y = dotProduct(w, uPerp);
  return Math.atan2(y, x);
}

// src/bounds.ts
var LOW32_MASK6 = 0xffffffffn;
var RAD2DEG3 = 180 / Math.PI;
var NORTH_POLE = [0, 0, 1];
var SOUTH_POLE = [0, 0, -1];
var PARALLEL_STEP_DEG = 0.5;
var POLE_EPS_DEG = 1e-9;
var EPS2 = 1e-12;
function clampUnit(x) {
  return Math.max(-1, Math.min(1, x));
}
function latFromZ(z) {
  return Math.asin(clampUnit(z)) * RAD2DEG3;
}
function isOnMinorArc(p, a, b, n) {
  return dotProduct(crossProduct(a, p), n) >= -EPS2 && dotProduct(crossProduct(p, b), n) >= -EPS2;
}
function arcLatExtrema(a, b) {
  const latA = latFromZ(a[2]);
  const latB = latFromZ(b[2]);
  let minLat = Math.min(latA, latB);
  let maxLat = Math.max(latA, latB);
  const nRaw = crossProduct(a, b);
  const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]);
  if (nLen < EPS2) {
    return [minLat, maxLat];
  }
  const n = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];
  const px = -n[0] * n[2];
  const py = -n[1] * n[2];
  const pz = 1 - n[2] * n[2];
  const pLen = Math.hypot(px, py, pz);
  if (pLen < EPS2) {
    return [minLat, maxLat];
  }
  const pMax = [px / pLen, py / pLen, pz / pLen];
  const pMin = [-pMax[0], -pMax[1], -pMax[2]];
  if (isOnMinorArc(pMax, a, b, n)) {
    maxLat = Math.max(maxLat, latFromZ(pMax[2]));
  }
  if (isOnMinorArc(pMin, a, b, n)) {
    minLat = Math.min(minLat, latFromZ(pMin[2]));
  }
  return [minLat, maxLat];
}
function pushEdgeLngIntervals(out, lngA, lngB) {
  let delta = lngB - lngA;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  if (delta >= 0) {
    const end = lngA + delta;
    if (end <= 180) {
      out.push([lngA, end]);
    } else {
      out.push([lngA, 180], [-180, end - 360]);
    }
  } else {
    const start = lngA + delta;
    if (start >= -180) {
      out.push([start, lngA]);
    } else {
      out.push([start + 360, 180], [-180, lngA]);
    }
  }
}
function mergeLongitudeIntervals(intervals) {
  if (intervals.length === 0) return [-180, 180];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const curr = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] <= curr[1] + EPS2) {
      if (next[1] > curr[1]) curr[1] = next[1];
    } else {
      merged.push([next[0], next[1]]);
    }
  }
  if (merged.length === 1) {
    return merged[0];
  }
  let maxGap = -1;
  let gapStart = 0;
  let gapEnd = 0;
  for (let i = 0; i < merged.length; i++) {
    const a = merged[i];
    const b = merged[(i + 1) % merged.length];
    const gap = i === merged.length - 1 ? b[0] + 360 - a[1] : b[0] - a[1];
    if (gap > maxGap) {
      maxGap = gap;
      gapStart = a[1];
      gapEnd = b[0];
    }
  }
  if (maxGap <= EPS2) {
    return [-180, 180];
  }
  return [gapEnd, gapStart];
}
function boundaryForCell(id, mode) {
  const effectiveMode = mode ?? (isDualCellId(id) ? "hexDual" : "triangle");
  if (effectiveMode === "hexDual") {
    return getHexDualBoundary(id);
  }
  if (!isPrimalCellId(id)) {
    throw new TypeError(
      `Expected primal triangle cell ID in 'triangle' mode, received dual ID 0x${id.toString(16)}`
    );
  }
  return cellToBoundary(id);
}
function boundaryBBox(boundary) {
  const n = boundary.length;
  const vectors = boundary.map((c) => geoToVector3D(c.lat, c.lng));
  const closedRing = [...boundary, boundary[0]];
  let minLat = Infinity;
  let maxLat = -Infinity;
  const lngIntervals = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [eMinLat, eMaxLat] = arcLatExtrema(vectors[i], vectors[j]);
    if (eMinLat < minLat) minLat = eMinLat;
    if (eMaxLat > maxLat) maxLat = eMaxLat;
    pushEdgeLngIntervals(lngIntervals, boundary[i].lng, boundary[j].lng);
  }
  let touchesPole = false;
  if (maxLat >= 90 - POLE_EPS_DEG || isVectorInSphericalRing(NORTH_POLE, closedRing)) {
    maxLat = 90;
    touchesPole = true;
  }
  if (minLat <= -90 + POLE_EPS_DEG || isVectorInSphericalRing(SOUTH_POLE, closedRing)) {
    minLat = -90;
    touchesPole = true;
  }
  if (touchesPole) {
    return { bbox: [-180, minLat, 180, maxLat], touchesPole: true };
  }
  const [minLng, maxLng] = mergeLongitudeIntervals(lngIntervals);
  return { bbox: [minLng, minLat, maxLng, maxLat], touchesPole: false };
}
function validateBBox(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) {
    throw new TypeError("BBox must be a 4-element tuple [minLng, minLat, maxLng, maxLat]");
  }
  const [minLng, minLat, maxLng, maxLat] = bbox;
  if (!Number.isFinite(minLng) || !Number.isFinite(minLat) || !Number.isFinite(maxLng) || !Number.isFinite(maxLat)) {
    throw new TypeError(`BBox coordinates must be finite numbers. Received [${bbox.join(", ")}]`);
  }
  if (minLat < -90 || maxLat > 90 || minLat > maxLat) {
    throw new RangeError(
      `Invalid BBox latitude bounds: minLat=${minLat}, maxLat=${maxLat} (expected -90 <= minLat <= maxLat <= 90)`
    );
  }
  if (minLng < -180 || minLng > 180 || maxLng < -180 || maxLng > 180) {
    throw new RangeError(
      `Invalid BBox longitude bounds: minLng=${minLng}, maxLng=${maxLng} (expected [-180, 180])`
    );
  }
}
function buildBBoxRing(minLng, minLat, maxLng, maxLat) {
  const steps = Math.max(1, Math.ceil((maxLng - minLng) / PARALLEL_STEP_DEG));
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const lng = i === steps ? maxLng : minLng + (maxLng - minLng) * i / steps;
    ring.push({ lat: minLat, lng });
  }
  for (let i = steps; i >= 0; i--) {
    const lng = i === 0 ? minLng : minLng + (maxLng - minLng) * i / steps;
    ring.push({ lat: maxLat, lng });
  }
  ring.push({ lat: minLat, lng: minLng });
  return ring;
}
function cellToBBox(id, mode) {
  validateCellId(id);
  return boundaryBBox(boundaryForCell(id, mode)).bbox;
}
function cellsToBBox(cells, mode) {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError("cellsToBBox requires a non-empty array of TriHexId values");
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  let minLat = Infinity;
  let maxLat = -Infinity;
  let touchesPole = false;
  const lngIntervals = [];
  for (const id of cells) {
    const { bbox, touchesPole: cellPole } = boundaryBBox(boundaryForCell(id, mode));
    if (bbox[1] < minLat) minLat = bbox[1];
    if (bbox[3] > maxLat) maxLat = bbox[3];
    if (cellPole) {
      touchesPole = true;
    } else if (bbox[0] > bbox[2]) {
      lngIntervals.push([bbox[0], 180], [-180, bbox[2]]);
    } else {
      lngIntervals.push([bbox[0], bbox[2]]);
    }
  }
  if (touchesPole) {
    return [-180, minLat, 180, maxLat];
  }
  const [minLng, maxLng] = mergeLongitudeIntervals(lngIntervals);
  return [minLng, minLat, maxLng, maxLat];
}
function cellsToCentroid(cells, options) {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new RangeError("cellsToCentroid requires a non-empty array of TriHexId values");
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  const weights = options?.weights;
  if (Array.isArray(weights) && weights.length !== cells.length) {
    throw new RangeError(
      `Weights array length (${weights.length}) must match cells length (${cells.length})`
    );
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < cells.length; i++) {
    const id = cells[i];
    let w;
    if (weights === void 0) {
      w = cellArea(id, "rads2");
    } else if (Array.isArray(weights)) {
      w = weights[i];
    } else {
      w = weights.get(id) ?? 0;
    }
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) {
      throw new RangeError(`Cell weight must be a finite non-negative number. Received ${w}`);
    }
    if (w === 0) continue;
    const center = isDualCellId(id) ? getHexDual(id).center : cellToLatLng(id);
    const v = geoToVector3D(center.lat, center.lng);
    sx += w * v[0];
    sy += w * v[1];
    sz += w * v[2];
  }
  const len = Math.hypot(sx, sy, sz);
  if (len < EPS2) {
    throw new RangeError("Centroid is undefined (cell vectors cancel out or total weight is zero)");
  }
  return vector3DToGeo(normalize([sx, sy, sz]));
}
function bboxToCells(bbox, resolution, options) {
  validateBBox(bbox);
  validateResolution(resolution);
  const [minLng, minLat, maxLng, maxLat] = bbox;
  const effectiveOptions = { mode: "intersects", ...options };
  if (minLng <= maxLng) {
    return polygonToCells(
      buildBBoxRing(minLng, minLat, maxLng, maxLat),
      resolution,
      effectiveOptions
    );
  }
  const east = polygonToCells(
    buildBBoxRing(minLng, minLat, 180, maxLat),
    resolution,
    effectiveOptions
  );
  const west = polygonToCells(
    buildBBoxRing(-180, minLat, maxLng, maxLat),
    resolution,
    effectiveOptions
  );
  const merged = Array.from(/* @__PURE__ */ new Set([...east, ...west]));
  merged.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return merged;
}
function cellsToBigInt64Array(cells) {
  if (!Array.isArray(cells)) {
    throw new TypeError("cellsToBigInt64Array expects an array of TriHexId values");
  }
  const out = new BigInt64Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    validateCellId(cells[i]);
    out[i] = cells[i];
  }
  return out;
}
function bigInt64ArrayToCells(arr) {
  if (!(arr instanceof BigInt64Array)) {
    throw new TypeError("bigInt64ArrayToCells expects a BigInt64Array");
  }
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const id = arr[i];
    validateCellId(id);
    out[i] = id;
  }
  return out;
}
function latLngsToCells(coords, resolution, out) {
  if (!(coords instanceof Float64Array) || (coords.length & 1) !== 0) {
    throw new TypeError(
      "latLngsToCells expects an even-length Float64Array of interleaved [lat, lng] pairs"
    );
  }
  validateResolution(resolution);
  const count = coords.length >>> 1;
  const result = out ?? new BigInt64Array(count);
  if (result.length < count) {
    throw new RangeError(
      `Output BigInt64Array length ${result.length} is smaller than point count ${count}`
    );
  }
  for (let i = 0; i < count; i++) {
    const lat = coords[i * 2];
    const lng = coords[i * 2 + 1];
    validateCoordinates(lat, lng);
    projectGeoToFaceScratch(lat, lng);
    const face = PROJ_SCRATCH[0];
    const mortonNum = barycentricToMortonInt(PROJ_SCRATCH[1], PROJ_SCRATCH[2], resolution);
    result[i] = PRIMAL_PREFIX[face * 16 + resolution] | BigInt(mortonNum);
  }
  return result;
}
function cellsToLatLngs(cells, out) {
  const isTyped = cells instanceof BigInt64Array;
  if (!isTyped && !Array.isArray(cells)) {
    throw new TypeError("cellsToLatLngs expects a BigInt64Array or array of TriHexId values");
  }
  const count = cells.length;
  const result = out ?? new Float64Array(count * 2);
  if (result.length < count * 2) {
    throw new RangeError(
      `Output Float64Array length ${result.length} is smaller than required ${count * 2}`
    );
  }
  for (let i = 0; i < count; i++) {
    const id = cells[i];
    validateCellId(id);
    const hi = Number(id >> 32n);
    const lo = Number(id & LOW32_MASK6);
    const face = hi >>> 26 & 31;
    const resolution = hi >>> 22 & 15;
    if ((hi & 2097152) !== 0) {
      const I = (hi & 1023) << 6 | lo >>> 26;
      const J = lo >>> 10 & 65535;
      const N = 1 << resolution;
      inverseProjectFromFaceInto(face, I / N, J / N, result, i * 2);
      continue;
    }
    let ax = 0;
    let ay = 0;
    let bx = 1;
    let by = 0;
    let cx = 0;
    let cy = 1;
    for (let r = resolution - 1; r >= 0; r--) {
      const quad = lo >>> r * 2 & 3;
      const mabx = (ax + bx) * 0.5;
      const maby = (ay + by) * 0.5;
      const mbcx = (bx + cx) * 0.5;
      const mbcy = (by + cy) * 0.5;
      const mcax = (cx + ax) * 0.5;
      const mcay = (cy + ay) * 0.5;
      if (quad === 0) {
        bx = mabx;
        by = maby;
        cx = mcax;
        cy = mcay;
      } else if (quad === 1) {
        ax = mabx;
        ay = maby;
        cx = mbcx;
        cy = mbcy;
      } else if (quad === 2) {
        ax = mcax;
        ay = mcay;
        bx = mbcx;
        by = mbcy;
      } else {
        ax = mabx;
        ay = maby;
        bx = mbcx;
        by = mbcy;
        cx = mcax;
        cy = mcay;
      }
    }
    inverseProjectFromFaceInto(face, (ax + bx + cx) / 3, (ay + by + cy) / 3, result, i * 2);
  }
  return result;
}

// src/analytics/zonal.ts
var DEFAULT_MAX_PIXELS = 4e6;
var METERS_PER_DEG_LAT = 111320;
function validateRaster(raster) {
  if (!raster || typeof raster.read !== "function") {
    throw new TypeError("Expected a RasterSource object with a read(x, y) function");
  }
  if (!Number.isInteger(raster.width) || raster.width <= 0 || !Number.isInteger(raster.height) || raster.height <= 0) {
    throw new RangeError(
      `Raster dimensions must be positive integers. Received ${raster.width}x${raster.height}`
    );
  }
  if (!Array.isArray(raster.geoTransform) || raster.geoTransform.length !== 6) {
    throw new TypeError("Raster geoTransform must be a 6-element numeric tuple");
  }
}
function isValidPixel(value, noData) {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (noData !== void 0 && !Number.isNaN(noData) && value === noData) return false;
  return true;
}
function pixelToGeo(gt, col, row) {
  const lng = gt[0] + col * gt[1] + row * gt[2];
  const lat = gt[3] + col * gt[4] + row * gt[5];
  return { lat, lng };
}
function geoToPixel(gt, lat, lng) {
  const det = gt[1] * gt[5] - gt[2] * gt[4];
  if (Math.abs(det) < 1e-18) return null;
  const dx = lng - gt[0];
  const dy = lat - gt[3];
  return {
    col: (gt[5] * dx - gt[2] * dy) / det,
    row: (-gt[4] * dx + gt[1] * dy) / det
  };
}
function normalizeLng(lng) {
  let out = lng;
  while (out < -180) out += 360;
  while (out > 180) out -= 360;
  return out;
}
function encodePoint(lat, lng, resolution, mode) {
  if (mode === "hexDual") {
    return latLngToDualCell(lat, lng, resolution);
  }
  const vec = geoToVector3D(lat, lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}
function rasterBBox(raster) {
  const corners = [
    pixelToGeo(raster.geoTransform, 0, 0),
    pixelToGeo(raster.geoTransform, raster.width, 0),
    pixelToGeo(raster.geoTransform, 0, raster.height),
    pixelToGeo(raster.geoTransform, raster.width, raster.height)
  ];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const c of corners) {
    if (c.lat < minLat) minLat = c.lat;
    if (c.lat > maxLat) maxLat = c.lat;
    if (c.lng < minLng) minLng = c.lng;
    if (c.lng > maxLng) maxLng = c.lng;
  }
  return [
    Math.max(-180, Math.min(180, minLng)),
    Math.max(-90, Math.min(90, minLat)),
    Math.max(-180, Math.min(180, maxLng)),
    Math.max(-90, Math.min(90, maxLat))
  ];
}
function pixelSpacingMeters(raster) {
  const mid = pixelToGeo(raster.geoTransform, raster.width * 0.5, raster.height * 0.5);
  const cosLat = Math.max(1e-6, Math.cos(mid.lat * Math.PI / 180));
  const gt = raster.geoTransform;
  const dxDeg = Math.hypot(gt[1], gt[4]);
  const dyDeg = Math.hypot(gt[2], gt[5]);
  return Math.max(dxDeg * METERS_PER_DEG_LAT * cosLat, dyDeg * METERS_PER_DEG_LAT);
}
function updateAcc(acc, value) {
  acc.sum += value;
  acc.count += 1;
  if (value < acc.min) acc.min = value;
  if (value > acc.max) acc.max = value;
}
function finalizeAcc(acc, agg) {
  switch (agg) {
    case "sum":
      return acc.sum;
    case "min":
      return acc.min;
    case "max":
      return acc.max;
    case "count":
      return acc.count;
    case "mean":
      return acc.sum / acc.count;
  }
}
function rasterToCells(raster, resolution, options = {}) {
  validateRaster(raster);
  validateResolution(resolution);
  const agg = options.agg ?? "mean";
  if (agg !== "mean" && agg !== "sum" && agg !== "max" && agg !== "min" && agg !== "count") {
    throw new TypeError(`Unsupported raster aggregation "${String(agg)}"`);
  }
  const mode = options.mode ?? "triangle";
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const cellEdgeMeters = getResolutionAvgEdgeLength(resolution, "m");
  const pxMeters = pixelSpacingMeters(raster);
  const accumulators = /* @__PURE__ */ new Map();
  const record = (id, value) => {
    let acc = accumulators.get(id);
    if (!acc) {
      acc = { sum: 0, min: Infinity, max: -Infinity, count: 0 };
      accumulators.set(id, acc);
    }
    updateAcc(acc, value);
  };
  if (pxMeters <= cellEdgeMeters) {
    const totalPixels = raster.width * raster.height;
    if (totalPixels > maxPixels) {
      throw new RangeError(
        `rasterToCells: raster contains ${totalPixels.toLocaleString()} pixels, exceeding maxPixels (${maxPixels.toLocaleString()})`
      );
    }
    for (let y = 0; y < raster.height; y++) {
      for (let x = 0; x < raster.width; x++) {
        const value = raster.read(x, y);
        if (!isValidPixel(value, raster.noData)) continue;
        const { lat, lng } = pixelToGeo(raster.geoTransform, x + 0.5, y + 0.5);
        if (lat < -90 || lat > 90) continue;
        const id = encodePoint(lat, normalizeLng(lng), resolution, mode);
        record(id, value);
      }
    }
  } else {
    const bbox = rasterBBox(raster);
    const primalCells = bboxToCells(bbox, resolution);
    const seen = /* @__PURE__ */ new Set();
    const candidates = mode === "hexDual" ? primalCells.flatMap((c) => {
      const p = cellToLatLng(c);
      return [latLngToDualCell(p.lat, p.lng, resolution)];
    }) : primalCells;
    for (const id of candidates) {
      if (seen.has(id)) continue;
      seen.add(id);
      const center = mode === "hexDual" ? getHexDual(id).center : cellToLatLng(id);
      const px = geoToPixel(raster.geoTransform, center.lat, center.lng);
      if (!px) continue;
      const x = Math.floor(px.col);
      const y = Math.floor(px.row);
      if (x < 0 || x >= raster.width || y < 0 || y >= raster.height) continue;
      const value = raster.read(x, y);
      if (!isValidPixel(value, raster.noData)) continue;
      record(id, value);
    }
  }
  const out = /* @__PURE__ */ new Map();
  for (const [id, acc] of accumulators) {
    out.set(id, finalizeAcc(acc, agg));
  }
  return out;
}
function zonalStats(cells, raster, options = {}) {
  validateRaster(raster);
  if (!Array.isArray(cells)) {
    throw new TypeError("zonalStats expects an array of TriHexId values");
  }
  if (cells.length === 0) {
    return { mean: NaN, sum: 0, min: NaN, max: NaN, count: 0 };
  }
  for (const id of cells) {
    validateCellId(id);
  }
  validateHomogeneousType(cells);
  validateSameResolution(cells);
  const mode = options.mode ?? (isDualCellId(cells[0]) ? "hexDual" : "triangle");
  if (mode === "hexDual" && !isDualCellId(cells[0])) {
    throw new TypeError(
      `Expected dual Voronoi cell IDs in 'hexDual' mode, received primal ID 0x${cells[0].toString(16)}`
    );
  }
  if (mode === "triangle" && !isPrimalCellId(cells[0])) {
    throw new TypeError(
      `Expected primal triangle cell IDs in 'triangle' mode, received dual ID 0x${cells[0].toString(16)}`
    );
  }
  const resolution = Number(cells[0] >> 54n & 0x0fn);
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const cellSet = new Set(cells);
  const acc = { sum: 0, min: Infinity, max: -Infinity, count: 0 };
  const cellEdgeMeters = getResolutionAvgEdgeLength(resolution, "m");
  const pxMeters = pixelSpacingMeters(raster);
  if (pxMeters > cellEdgeMeters) {
    for (const id of cellSet) {
      const center = mode === "hexDual" ? getHexDual(id).center : cellToLatLng(id);
      const px = geoToPixel(raster.geoTransform, center.lat, center.lng);
      if (!px) continue;
      const x = Math.floor(px.col);
      const y = Math.floor(px.row);
      if (x < 0 || x >= raster.width || y < 0 || y >= raster.height) continue;
      const value = raster.read(x, y);
      if (isValidPixel(value, raster.noData)) {
        updateAcc(acc, value);
      }
    }
  } else {
    const bbox = cellsToBBox(cells, mode);
    const lngWindows = bbox[0] <= bbox[2] ? [[bbox[0], bbox[2]]] : [
      [bbox[0], 180],
      [-180, bbox[2]]
    ];
    let totalWindowPixels = 0;
    const windows = [];
    for (const [wMinLng, wMaxLng] of lngWindows) {
      const corners = [
        geoToPixel(raster.geoTransform, bbox[1], wMinLng),
        geoToPixel(raster.geoTransform, bbox[1], wMaxLng),
        geoToPixel(raster.geoTransform, bbox[3], wMinLng),
        geoToPixel(raster.geoTransform, bbox[3], wMaxLng)
      ].filter((p) => p !== null);
      if (corners.length === 0) continue;
      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.col))));
      const x1 = Math.min(raster.width - 1, Math.ceil(Math.max(...corners.map((p) => p.col))));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.row))));
      const y1 = Math.min(raster.height - 1, Math.ceil(Math.max(...corners.map((p) => p.row))));
      if (x0 > x1 || y0 > y1) continue;
      totalWindowPixels += (x1 - x0 + 1) * (y1 - y0 + 1);
      windows.push({ x0, x1, y0, y1 });
    }
    if (totalWindowPixels > maxPixels) {
      throw new RangeError(
        `zonalStats: pixel window contains ${totalWindowPixels.toLocaleString()} pixels, exceeding maxPixels (${maxPixels.toLocaleString()})`
      );
    }
    for (const win of windows) {
      for (let y = win.y0; y <= win.y1; y++) {
        for (let x = win.x0; x <= win.x1; x++) {
          const { lat, lng } = pixelToGeo(raster.geoTransform, x + 0.5, y + 0.5);
          if (lat < -90 || lat > 90) continue;
          const id = encodePoint(lat, normalizeLng(lng), resolution, mode);
          if (!cellSet.has(id)) continue;
          const value = raster.read(x, y);
          if (isValidPixel(value, raster.noData)) {
            updateAcc(acc, value);
          }
        }
      }
    }
  }
  if (acc.count === 0) {
    return { mean: NaN, sum: 0, min: NaN, max: NaN, count: 0 };
  }
  return {
    mean: acc.sum / acc.count,
    sum: acc.sum,
    min: acc.min,
    max: acc.max,
    count: acc.count
  };
}

// src/corridor.ts
function encodeCoord(c, resolution, mode) {
  if (mode === "hexDual") {
    return latLngToDualCell(c.lat, c.lng, resolution);
  }
  const vec = geoToVector3D(c.lat, c.lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}
function routeCorridor(route, resolution, options) {
  if (!Array.isArray(route) || route.length < 2) {
    throw new RangeError("routeCorridor requires at least 2 route waypoints");
  }
  validateResolution(resolution);
  const etas = options.etaTimestamps;
  if (!Array.isArray(etas) || etas.length !== route.length) {
    throw new RangeError(
      `etaTimestamps length (${etas?.length ?? 0}) must match route length (${route.length})`
    );
  }
  for (let i = 0; i < route.length; i++) {
    validateCoordinates(route[i].lat, route[i].lng);
    if (typeof etas[i] !== "number" || !Number.isFinite(etas[i])) {
      throw new RangeError(`etaTimestamps[${i}] must be a finite number. Received ${etas[i]}`);
    }
    if (i > 0 && etas[i] < etas[i - 1]) {
      throw new RangeError("etaTimestamps must be monotonically non-decreasing");
    }
  }
  const mode = options.mode ?? "triangle";
  const bufferK = options.bufferK ?? 1;
  const maxRadius = mode === "hexDual" ? MAX_HEX_RING_RADIUS : MAX_CELL_RING_RADIUS;
  validateRadius(bufferK, maxRadius);
  const slackMs = options.timeSlackMs ?? 6e4;
  if (typeof slackMs !== "number" || !Number.isFinite(slackMs) || slackMs < 0) {
    throw new RangeError(`timeSlackMs must be a finite non-negative number. Received ${slackMs}`);
  }
  const cellRadius = getResolutionCellRadius(resolution);
  const stepMeters = Math.max(2, cellRadius * 0.4);
  const windows = /* @__PURE__ */ new Map();
  const record = (cell, t, hopOffset) => {
    const tMin = t - slackMs;
    const tMax = t + slackMs;
    const existing = windows.get(cell);
    if (!existing) {
      windows.set(cell, { cell, tMin, tMax, hopOffset });
    } else {
      windows.set(cell, {
        cell,
        tMin: Math.min(existing.tMin, tMin),
        tMax: Math.max(existing.tMax, tMax),
        hopOffset: Math.min(existing.hopOffset, hopOffset)
      });
    }
  };
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const tA = etas[i];
    const tB = etas[i + 1];
    const dist = geodesicDistance(a, b);
    const steps = Math.max(1, Math.min(2e3, Math.ceil(dist / stepMeters)));
    const vA = geoToVector3D(a.lat, a.lng);
    const vB = geoToVector3D(b.lat, b.lng);
    for (let s = 0; s <= steps; s++) {
      const frac = s / steps;
      const coord = s === 0 ? a : s === steps ? b : vector3DToGeo(slerp(vA, vB, frac));
      const t = tA + (tB - tA) * frac;
      const centerCell = encodeCoord(coord, resolution, mode);
      if (bufferK === 0) {
        record(centerCell, t, 0);
      } else {
        const shells = mode === "hexDual" ? hexRingDistances(centerCell, bufferK) : cellDiskDistances(centerCell, bufferK);
        for (let hop = 0; hop < shells.length; hop++) {
          for (const nb of shells[hop]) {
            record(nb, t, hop);
          }
        }
      }
    }
  }
  return { resolution, mode, windows };
}
function checkCorridorStatus(corridor, cell, t) {
  const win = corridor.windows.get(cell);
  if (!win) {
    return "OFF_ROUTE";
  }
  if (t < win.tMin) {
    return "EARLY";
  }
  if (t > win.tMax) {
    return "LATE";
  }
  return "ON_ROUTE";
}
function isInCorridor(corridor, cell, t) {
  return checkCorridorStatus(corridor, cell, t) === "ON_ROUTE";
}

// src/directed-edge.ts
function isDirectedEdge(id) {
  if (typeof id !== "bigint") return false;
  if (id < 0n || id > BIT_LAYOUT.MAX_SIGNED_INT64) return false;
  if ((id & EDGE_BIT_LAYOUT.EDGE_FLAG_MASK) === 0n) return false;
  try {
    validateDirectedEdge(id);
    return true;
  } catch {
    return false;
  }
}
function validateDirectedEdge(edgeId) {
  if (typeof edgeId !== "bigint") {
    throw new TypeError(`Expected BigInt for TriHexEdgeId, received ${typeof edgeId}`);
  }
  if (edgeId < 0n || edgeId > BIT_LAYOUT.MAX_SIGNED_INT64) {
    throw new RangeError(
      `TriHexEdgeId 0x${edgeId.toString(16)} is out of signed 63-bit range [0, 0x7fffffffffffffff]`
    );
  }
  if ((edgeId & EDGE_BIT_LAYOUT.EDGE_FLAG_MASK) === 0n) {
    throw new RangeError(
      `TriHexEdgeId 0x${edgeId.toString(16)} is missing directed edge flag (bit 52 must be 1)`
    );
  }
  const origin = edgeId & EDGE_BIT_LAYOUT.ORIGIN_MASK;
  validateCellId(origin);
  const edgeIndex = Number(edgeId >> EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT & 0x7n);
  const isDual = (origin >> 53n & 1n) === 1n;
  if (!isDual) {
    if (edgeIndex < 0 || edgeIndex > 2) {
      throw new RangeError(
        `Primal directed edge 0x${edgeId.toString(16)} has invalid edgeIndex ${edgeIndex} (must be 0..2)`
      );
    }
  } else {
    const dual = getHexDual(origin);
    if (edgeIndex < 0 || edgeIndex >= dual.neighbors.length) {
      throw new RangeError(
        `Dual directed edge 0x${edgeId.toString(16)} has invalid edgeIndex ${edgeIndex} (must be 0..${dual.neighbors.length - 1} for ${dual.isPentagon ? "pentagon" : "hexagon"})`
      );
    }
  }
}
function getDirectedEdge(origin, destination) {
  validateCellId(origin);
  validateCellId(destination);
  const originDual = isDualCellId(origin);
  const destDual = isDualCellId(destination);
  if (originDual !== destDual) {
    throw new TypeError(
      `Cannot construct directed edge between heterogeneous cell types (origin is ${originDual ? "dual" : "primal"}, destination is ${destDual ? "dual" : "primal"})`
    );
  }
  if (!originDual) {
    const neighbors = getCellNeighbors(origin);
    const index = neighbors.findIndex((n) => n === destination);
    if (index === -1) {
      throw new RangeError(
        `Cells 0x${origin.toString(16)} and 0x${destination.toString(16)} are not adjacent: destination is not an edge neighbor of origin`
      );
    }
    return origin | EDGE_BIT_LAYOUT.EDGE_FLAG_MASK | BigInt(index) << EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT;
  } else {
    const dual = getHexDual(origin);
    const index = dual.neighbors.findIndex((n) => n === destination);
    if (index === -1) {
      throw new RangeError(
        `Dual cells 0x${origin.toString(16)} and 0x${destination.toString(16)} are not adjacent: destination is not a Voronoi neighbor of origin`
      );
    }
    return origin | EDGE_BIT_LAYOUT.EDGE_FLAG_MASK | BigInt(index) << EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT;
  }
}
function getDirectedEdgeOrigin(edgeId) {
  validateDirectedEdge(edgeId);
  return edgeId & EDGE_BIT_LAYOUT.ORIGIN_MASK;
}
function getDirectedEdgeDestination(edgeId) {
  validateDirectedEdge(edgeId);
  const origin = edgeId & EDGE_BIT_LAYOUT.ORIGIN_MASK;
  const edgeIndex = Number(edgeId >> EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT & 0x7n);
  const isDual = (origin >> 53n & 1n) === 1n;
  if (!isDual) {
    const neighbors = getCellNeighbors(origin);
    return neighbors[edgeIndex];
  } else {
    const dual = getHexDual(origin);
    return dual.neighbors[edgeIndex];
  }
}
function getDirectedEdgeBoundary(edgeId) {
  validateDirectedEdge(edgeId);
  const origin = edgeId & EDGE_BIT_LAYOUT.ORIGIN_MASK;
  const edgeIndex = Number(edgeId >> EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT & 0x7n);
  const isDual = (origin >> 53n & 1n) === 1n;
  if (!isDual) {
    const [a, b, c] = cellToBoundary(origin);
    if (edgeIndex === 0) return [a, b];
    if (edgeIndex === 1) return [b, c];
    return [c, a];
  } else {
    const dest = getDirectedEdgeDestination(edgeId);
    const originDual = getHexDual(origin);
    const destDual = getHexDual(dest);
    const shared = [];
    for (const p1 of originDual.boundary) {
      for (const p2 of destDual.boundary) {
        const dLat = Math.abs(p1.lat - p2.lat);
        const dLng = Math.abs(p1.lng - p2.lng);
        if (dLat < 1e-5 && (dLng < 1e-5 || Math.abs(dLng - 360) < 1e-5)) {
          if (!shared.some((s) => Math.abs(s.lat - p1.lat) < 1e-5 && Math.abs(s.lng - p1.lng) < 1e-5)) {
            shared.push(p1);
          }
        }
      }
    }
    if (shared.length >= 2) {
      return [shared[0], shared[1]];
    }
    return [originDual.boundary[0], originDual.boundary[1]];
  }
}
function getDirectedEdgeDetails(edgeId) {
  validateDirectedEdge(edgeId);
  const origin = getDirectedEdgeOrigin(edgeId);
  const destination = getDirectedEdgeDestination(edgeId);
  const edgeIndex = Number(edgeId >> EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT & 0x7n);
  const isDual = (origin >> 53n & 1n) === 1n;
  const boundary = getDirectedEdgeBoundary(edgeId);
  return {
    edgeId,
    origin,
    destination,
    edgeIndex,
    isDual,
    boundary
  };
}
function originToDirectedEdges(origin) {
  validateCellId(origin);
  const isDual = isDualCellId(origin);
  if (!isDual) {
    const edges = [];
    for (let i = 0n; i < 3n; i++) {
      edges.push(origin | EDGE_BIT_LAYOUT.EDGE_FLAG_MASK | i << EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT);
    }
    return edges;
  } else {
    const dual = getHexDual(origin);
    const count = BigInt(dual.neighbors.length);
    const edges = [];
    for (let i = 0n; i < count; i++) {
      edges.push(origin | EDGE_BIT_LAYOUT.EDGE_FLAG_MASK | i << EDGE_BIT_LAYOUT.EDGE_INDEX_SHIFT);
    }
    return edges;
  }
}
function getDirectedEdgeLength(edgeId) {
  validateDirectedEdge(edgeId);
  const [p1, p2] = getDirectedEdgeBoundary(edgeId);
  return geodesicDistance(p1, p2);
}

// src/serialization.ts
var HEX_REGEX = /^(0x)?[0-9a-fA-F]{1,16}$/;
function cellToString(id) {
  validateCellId(id);
  return id.toString(16).toLowerCase().padStart(16, "0");
}
function stringToCell(str) {
  if (typeof str !== "string" || !str.trim()) {
    throw new TypeError(`Expected non-empty string, received ${typeof str}`);
  }
  const cleanStr = str.trim();
  if (!HEX_REGEX.test(cleanStr)) {
    throw new Error(`Invalid TriHexId hexadecimal format: "${str}"`);
  }
  const id = BigInt(cleanStr.startsWith("0x") ? cleanStr : `0x${cleanStr}`);
  validateCellId(id);
  return id;
}
function bigIntReplacer(_key, value) {
  if (typeof value === "bigint") {
    return cellToString(value);
  }
  return value;
}

// src/dispatch.ts
var DEFAULT_SHARD_RESOLUTION = 4;
function getSpatialShard(cellId, shardResolution = DEFAULT_SHARD_RESOLUTION) {
  const parent = cellToParent(cellId, shardResolution);
  return cellToString(parent).substring(8, 16);
}
function formatCellKey(cityId, cellId, shardResolution = DEFAULT_SHARD_RESOLUTION) {
  const shard = getSpatialShard(cellId, shardResolution);
  const hex = cellToString(cellId);
  return `{${cityId}:${shard}}:cell:${hex}`;
}
function formatDriverKey(cityId, driverId, cellId, shardResolution = DEFAULT_SHARD_RESOLUTION) {
  if (cellId !== void 0) {
    const shard = getSpatialShard(cellId, shardResolution);
    return `{${cityId}:${shard}}:driver:${driverId}`;
  }
  return `{${cityId}:global}:driver:${driverId}`;
}
var MIGRATE_DRIVER_LUA = `
local newCellKey = KEYS[1]
local driverPosKey = KEYS[2]
local driverId = ARGV[1]
local cellTtl = tonumber(ARGV[2])
local driverTtl = tonumber(ARGV[3])
local payload = ARGV[4]
local incoming = cjson.decode(payload)
local incomingVersion = tonumber(incoming.version) or 0

local existingRaw = redis.call("GET", driverPosKey)
if existingRaw then
  local existing = cjson.decode(existingRaw)
  local existingVersion = tonumber(existing.version) or 0
  if existingVersion >= incomingVersion then
    return 0 -- Stale or duplicate update rejected
  end

  local oldCellKey = existing.cellKey
  if oldCellKey and oldCellKey ~= "" and oldCellKey ~= newCellKey then
    pcall(redis.call, "SREM", oldCellKey, driverId)
  end
end

redis.call("SADD", newCellKey, driverId)
if cellTtl and cellTtl > 0 then
  redis.call("EXPIRE", newCellKey, cellTtl)
end

redis.call("SET", driverPosKey, payload, "EX", driverTtl)
return 1
`;
var REMOVE_DRIVER_LUA = `
local driverPosKey = KEYS[1]
local driverId = ARGV[1]
local tombstoneTtl = tonumber(ARGV[2]) or 60
local tombstonePayload = ARGV[3]
local incoming = cjson.decode(tombstonePayload)
local incomingVersion = tonumber(incoming.version) or 0

local existingRaw = redis.call("GET", driverPosKey)
if existingRaw then
  local existing = cjson.decode(existingRaw)
  local existingVersion = tonumber(existing.version) or 0
  if existingVersion > incomingVersion then
    return 0 -- Stale offline request rejected
  end

  local cellKey = existing.cellKey
  if cellKey and cellKey ~= "" then
    pcall(redis.call, "SREM", cellKey, driverId)
  end
end

redis.call("SET", driverPosKey, tombstonePayload, "EX", tombstoneTtl)
return 1
`;
var InMemoryDriverRegistry = class {
  cellDrivers = /* @__PURE__ */ new Map();
  driverPositions = /* @__PURE__ */ new Map();
  update(pos) {
    const key = `${pos.cityId}:${pos.driverId}`;
    const existing = this.driverPositions.get(key);
    if (existing && existing.version >= pos.version) {
      return false;
    }
    const newCellKey = formatCellKey(pos.cityId, pos.cellId);
    if (existing && existing.cellKey && existing.cellKey !== newCellKey) {
      this.cellDrivers.get(existing.cellKey)?.delete(pos.driverId);
    }
    let drivers = this.cellDrivers.get(newCellKey);
    if (!drivers) {
      drivers = /* @__PURE__ */ new Set();
      this.cellDrivers.set(newCellKey, drivers);
    }
    drivers.add(pos.driverId);
    this.driverPositions.set(key, { ...pos, cellKey: newCellKey });
    return true;
  }
  remove(cityId, driverId, cellId, version) {
    const key = `${cityId}:${driverId}`;
    const existing = this.driverPositions.get(key);
    const tombstoneVer = version ?? Date.now();
    if (existing && existing.version >= tombstoneVer) {
      return false;
    }
    const currentCellId = cellId ?? existing?.cellId;
    if (currentCellId !== void 0) {
      const cellKey = formatCellKey(cityId, currentCellId);
      this.cellDrivers.get(cellKey)?.delete(driverId);
    }
    this.driverPositions.set(key, {
      driverId,
      lat: existing?.lat ?? 0,
      lng: existing?.lng ?? 0,
      cellId: currentCellId ?? 0n,
      cityId,
      version: tombstoneVer,
      updatedAt: Date.now(),
      status: "REMOVED",
      cellKey: ""
    });
    return true;
  }
  getDriversInCell(cellKey) {
    return Array.from(this.cellDrivers.get(cellKey) ?? []);
  }
  getDriverPosition(driverKey) {
    let pos = this.driverPositions.get(driverKey);
    if (!pos) {
      const match = driverKey.match(/\{([^:]+):[^}]+\}:driver:(.+)/);
      if (match) {
        pos = this.driverPositions.get(`${match[1]}:${match[2]}`);
      }
    }
    if (!pos || pos.status === "REMOVED" || pos.status === "OFFLINE") return null;
    return pos;
  }
  clear() {
    this.cellDrivers.clear();
    this.driverPositions.clear();
  }
};
var InMemoryDriverSpatialStore = class {
  constructor(registry = new InMemoryDriverRegistry()) {
    this.registry = registry;
  }
  registry;
  async add(driverId, cell, version, metadata) {
    const cityId = metadata?.cityId ?? "default";
    this.registry.update({
      driverId,
      cellId: cell,
      version,
      cityId,
      lat: metadata?.lat ?? 0,
      lng: metadata?.lng ?? 0,
      updatedAt: metadata?.updatedAt ?? Date.now(),
      status: metadata?.status ?? "AVAILABLE"
    });
  }
  async remove(driverId, cell, version, cityId = "default") {
    this.registry.remove(cityId, driverId, cell, version);
  }
  async findCandidates(cells, limit, cityId = "default") {
    const result = [];
    for (const cell of cells) {
      const cellKey = formatCellKey(cityId, cell);
      const drivers = this.registry.getDriversInCell(cellKey);
      for (const d of drivers) {
        if (!result.includes(d)) {
          result.push(d);
          if (result.length >= limit) return result;
        }
      }
    }
    return result;
  }
  getRegistry() {
    return this.registry;
  }
};
var DispatchEngine = class {
  redis;
  inMemory = new InMemoryDriverRegistry();
  routeCostProvider;
  cellTtl;
  driverTtl;
  tombstoneTtl;
  defaultAverageSpeedMps;
  tier1Limit;
  tier2Limit;
  maxCells;
  maxDriversPerCell;
  rejectCrossBarrierFallback;
  constructor(options = {}) {
    this.redis = options.redisClient;
    this.routeCostProvider = options.routeCostProvider;
    this.cellTtl = options.cellTtlSeconds ?? 300;
    this.driverTtl = options.driverTtlSeconds ?? 60;
    this.tombstoneTtl = options.tombstoneTtlSeconds ?? 60;
    const speedKmh = options.defaultAverageSpeedKmh ?? 30;
    this.defaultAverageSpeedMps = speedKmh * 1e3 / 3600;
    this.tier1Limit = options.tier1CandidateLimit ?? 50;
    this.tier2Limit = options.tier2CandidateLimit ?? 5;
    this.maxCells = options.maxCellsPerSearch ?? 128;
    this.maxDriversPerCell = options.maxDriversPerCell ?? 250;
    this.rejectCrossBarrierFallback = options.rejectCrossBarrierFallback ?? false;
  }
  /**
   * Updates driver position atomically with authoritative monotonic version protection.
   * If Redis is provided, uses atomic Lua script. Otherwise updates in-memory registry.
   */
  async updateDriverPosition(position) {
    validateCoordinates(position.lat, position.lng);
    validateCellId(position.cellId);
    const version = position.version !== void 0 ? position.version : position.updatedAt ?? Date.now();
    if (!Number.isFinite(version) || version < 0) {
      throw new TypeError(`version must be a non-negative number, received ${position.version}`);
    }
    const effectivePos = { ...position, version };
    const newCellKey = formatCellKey(position.cityId, position.cellId);
    const driverKey = formatDriverKey(position.cityId, position.driverId, position.cellId);
    const payload = JSON.stringify({
      ...effectivePos,
      cellId: position.cellId.toString(),
      cellKey: newCellKey
    });
    if (this.redis) {
      const res = await this.redis.eval(
        MIGRATE_DRIVER_LUA,
        2,
        newCellKey,
        driverKey,
        position.driverId,
        this.cellTtl,
        this.driverTtl,
        payload
      );
      return res === 1;
    } else {
      return this.inMemory.update(effectivePos);
    }
  }
  /**
   * Atomically removes a driver when they go offline, writing a tombstone to prevent resurrection.
   */
  async removeDriver(cityId, driverId, currentCellId, version) {
    const driverKey = formatDriverKey(cityId, driverId, currentCellId);
    const tombstoneVersion = version ?? Date.now();
    const tombstonePayload = JSON.stringify({
      driverId,
      cityId,
      version: tombstoneVersion,
      updatedAt: Date.now(),
      status: "REMOVED"
    });
    if (this.redis) {
      const res = await this.redis.eval(
        REMOVE_DRIVER_LUA,
        1,
        driverKey,
        driverId,
        this.tombstoneTtl,
        tombstonePayload
      );
      return res === 1;
    } else {
      return this.inMemory.remove(cityId, driverId, currentCellId, tombstoneVersion);
    }
  }
  /**
   * Retrieves raw driver position by ID.
   */
  async getDriverPosition(cityId, driverId, cellId) {
    const driverKey = formatDriverKey(cityId, driverId, cellId);
    if (this.redis) {
      const raw = await this.redis.get(driverKey);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (parsed.status === "REMOVED" || parsed.status === "OFFLINE") return null;
        return {
          ...parsed,
          cellId: BigInt(parsed.cellId)
        };
      } catch {
        return null;
      }
    } else {
      return this.inMemory.getDriverPosition(driverKey);
    }
  }
  /**
   * Retrieves all driver IDs currently indexed in a spatial cell.
   */
  async getDriversInCell(cityId, cellId) {
    const cellKey = formatCellKey(cityId, cellId);
    if (this.redis) {
      return await this.redis.smembers(cellKey);
    } else {
      return this.inMemory.getDriversInCell(cellKey);
    }
  }
  /**
   * Finds, ranks, and dispatches candidate drivers for a pickup request using 3-Tier candidate generation and evaluation:
   *  - Tier 1: High-recall spatial candidate generation.
   *  - Tier 2: Road network routing & turn-by-turn ETA evaluation of retained candidates.
   *  - Tier 3: Dispatch scoring optimization.
   * Note: The final routed candidate is optimal within the retained candidate pool.
   */
  async findCandidates(query) {
    validateCoordinates(query.pickup.lat, query.pickup.lng);
    validateCellId(query.pickupCellId);
    const initialRadius = query.initialRadius ?? 1;
    const maxRadius = query.maxRadius ?? 3;
    const requiredStatus = query.requiredStatus ?? "AVAILABLE";
    const maxResults = query.maxResults ?? this.tier2Limit;
    const seenDriverIds = /* @__PURE__ */ new Set();
    const seenCells = /* @__PURE__ */ new Set();
    const candidateIds = [];
    for (let r = initialRadius; r <= maxRadius; r++) {
      const ringCells = cellDisk(query.pickupCellId, r);
      for (const cell of ringCells) {
        const cKey = cell.toString();
        if (seenCells.has(cKey)) continue;
        seenCells.add(cKey);
        if (seenCells.size > this.maxCells) break;
        const cellKey = formatCellKey(query.cityId, cell);
        let driversInCell = [];
        if (this.redis) {
          if (typeof this.redis.srandmember === "function") {
            driversInCell = await this.redis.srandmember(cellKey, this.maxDriversPerCell);
          } else {
            const allMembers = await this.redis.smembers(cellKey);
            driversInCell = allMembers.slice(0, this.maxDriversPerCell);
          }
        } else {
          const inMem = this.inMemory.getDriversInCell(cellKey);
          driversInCell = inMem.slice(0, this.maxDriversPerCell);
        }
        for (const dId of driversInCell) {
          if (!seenDriverIds.has(dId)) {
            seenDriverIds.add(dId);
            candidateIds.push({ driverId: dId, cellId: cell });
          }
        }
      }
      if (candidateIds.length >= this.tier1Limit || seenCells.size >= this.maxCells) {
        break;
      }
    }
    if (candidateIds.length === 0) {
      return [];
    }
    const activeCandidates = [];
    for (const cand of candidateIds) {
      const pos = await this.getDriverPosition(query.cityId, cand.driverId, cand.cellId);
      if (pos && (pos.status === void 0 || pos.status === requiredStatus)) {
        activeCandidates.push(pos);
      }
    }
    if (activeCandidates.length === 0) {
      return [];
    }
    const tier1Scored = activeCandidates.map((cand) => {
      const dist = geodesicDistance({ lat: cand.lat, lng: cand.lng }, query.pickup);
      const durationSec = dist / this.defaultAverageSpeedMps;
      return { pos: cand, dist, durationSec };
    });
    tier1Scored.sort((a, b) => a.durationSec - b.durationSec);
    const tier2PoolSize = Math.max(maxResults, Math.min(15, tier1Scored.length));
    const tier2Candidates = tier1Scored.slice(0, tier2PoolSize);
    const candidates = [];
    if (this.routeCostProvider) {
      const routePromises = tier2Candidates.map(async (cand) => {
        try {
          const cost = await this.routeCostProvider.getRouteCost(
            { lat: cand.pos.lat, lng: cand.pos.lng },
            query.pickup
          );
          return {
            driverId: cand.pos.driverId,
            lat: cand.pos.lat,
            lng: cand.pos.lng,
            cellId: cand.pos.cellId,
            geodesicDistanceMeters: Math.round(cand.dist),
            estimatedDurationSeconds: Math.round(cand.durationSec),
            routeDistanceMeters: Math.round(cost.distanceMeters),
            routeDurationSeconds: Math.round(cost.durationSeconds),
            finalScore: cost.durationSeconds,
            rank: 0,
            routingFallback: false,
            barrierPenalized: false
          };
        } catch {
          const sameCluster = isSameCluster(cand.pos.cellId, query.pickupCellId);
          if (this.rejectCrossBarrierFallback && !sameCluster) {
            return null;
          }
          const effectiveDist = effectiveDistance(cand.pos.cellId, query.pickupCellId, {
            barrierPenaltyMeters: 5e3
          });
          const isPenalized = effectiveDist > cand.dist * 1.2 || !sameCluster;
          const circuityFactor = isPenalized ? 2.5 : 1.6;
          const fallbackDurationSec = effectiveDist / this.defaultAverageSpeedMps * circuityFactor;
          return {
            driverId: cand.pos.driverId,
            lat: cand.pos.lat,
            lng: cand.pos.lng,
            cellId: cand.pos.cellId,
            geodesicDistanceMeters: Math.round(cand.dist),
            estimatedDurationSeconds: Math.round(cand.durationSec),
            routeDistanceMeters: Math.round(effectiveDist),
            routeDurationSeconds: Math.round(fallbackDurationSec),
            finalScore: fallbackDurationSec,
            rank: 0,
            routingFallback: true,
            barrierPenalized: isPenalized
          };
        }
      });
      const resolved = (await Promise.all(routePromises)).filter(
        (item) => item !== null
      );
      resolved.sort((a, b) => a.finalScore - b.finalScore);
      const culled = resolved.slice(0, maxResults);
      culled.forEach((item, index) => {
        item.rank = index + 1;
        candidates.push(item);
      });
    } else {
      const culled = tier2Candidates.slice(0, maxResults);
      culled.forEach((cand, index) => {
        const sameCluster = isSameCluster(cand.pos.cellId, query.pickupCellId);
        const effectiveDist = effectiveDistance(cand.pos.cellId, query.pickupCellId, {
          barrierPenaltyMeters: 5e3
        });
        const isPenalized = effectiveDist > cand.dist * 1.2 || !sameCluster;
        const circuity = isPenalized ? 2.5 : 1.6;
        const fallbackDur = effectiveDist / this.defaultAverageSpeedMps * circuity;
        candidates.push({
          driverId: cand.pos.driverId,
          lat: cand.pos.lat,
          lng: cand.pos.lng,
          cellId: cand.pos.cellId,
          geodesicDistanceMeters: Math.round(cand.dist),
          estimatedDurationSeconds: Math.round(cand.durationSec),
          routeDistanceMeters: Math.round(effectiveDist),
          routeDurationSeconds: Math.round(fallbackDur),
          finalScore: fallbackDur,
          rank: index + 1,
          routingFallback: true,
          barrierPenalized: isPenalized
        });
      });
    }
    return candidates;
  }
};

// src/spatial-union.ts
function quantizeCoord(c) {
  let lng = c.lng;
  while (lng < -180) lng += 360;
  while (lng >= 180) lng -= 360;
  return `${c.lat.toFixed(7)},${lng.toFixed(7)}`;
}
function cellsToMultiPolygon(cells, mode) {
  if (!Array.isArray(cells) || cells.length === 0) {
    return {
      type: "MultiPolygon",
      coordinates: []
    };
  }
  for (const c of cells) {
    validateCellId(c);
  }
  const uniqueCells = Array.from(new Set(cells));
  validateHomogeneousType(uniqueCells);
  const effectiveMode = mode ?? (isDualCellId(uniqueCells[0]) ? "hexDual" : "triangle");
  if (effectiveMode === "hexDual") {
    for (const c of uniqueCells) {
      if (!isDualCellId(c)) {
        throw new TypeError(
          `Expected dual Voronoi cell ID in 'hexDual' mode, received primal ID 0x${c.toString(16)}`
        );
      }
    }
    validateSameResolution(uniqueCells);
  } else {
    for (const c of uniqueCells) {
      if (!isPrimalCellId(c)) {
        throw new TypeError(
          `Expected primal triangle cell ID in 'triangle' mode, received dual ID 0x${c.toString(16)}`
        );
      }
    }
  }
  let normalizedCells = uniqueCells;
  if (effectiveMode === "triangle") {
    let maxRes = 0;
    for (const c of uniqueCells) {
      const { resolution } = unpackTriHexId(c);
      if (resolution > maxRes) maxRes = resolution;
    }
    const hasMixedRes = uniqueCells.some((c) => unpackTriHexId(c).resolution < maxRes);
    if (hasMixedRes) {
      normalizedCells = uncompactCells(uniqueCells, maxRes);
    }
  }
  const edges = /* @__PURE__ */ new Map();
  for (const cellId of normalizedCells) {
    const boundary = effectiveMode === "hexDual" ? getHexDualBoundary(cellId) : cellToBoundary(cellId);
    const k = boundary.length;
    for (let i = 0; i < k; i++) {
      const p1 = boundary[i];
      const p2 = boundary[(i + 1) % k];
      const k1 = quantizeCoord(p1);
      const k2 = quantizeCoord(p2);
      if (k1 === k2) continue;
      const edgeKey = `${k1}->${k2}`;
      const revKey = `${k2}->${k1}`;
      if (edges.has(revKey)) {
        edges.delete(revKey);
      } else {
        edges.set(edgeKey, { from: p1, to: p2, k1, k2 });
      }
    }
  }
  if (edges.size === 0) {
    return {
      type: "MultiPolygon",
      coordinates: []
    };
  }
  const adjacency = /* @__PURE__ */ new Map();
  for (const [, edge] of edges) {
    if (!adjacency.has(edge.k1)) {
      adjacency.set(edge.k1, []);
    }
    adjacency.get(edge.k1).push(edge);
  }
  const rawRings = [];
  while (edges.size > 0) {
    const startEdge = edges.values().next().value;
    edges.delete(`${startEdge.k1}->${startEdge.k2}`);
    const ring = [startEdge.from];
    let curr = startEdge;
    while (true) {
      ring.push(curr.to);
      const candidates = adjacency.get(curr.k2) || [];
      const available = candidates.filter((cand) => edges.has(`${cand.k1}->${cand.k2}`));
      if (available.length === 0) {
        break;
      }
      let nextEdge;
      if (available.length === 1) {
        nextEdge = available[0];
      } else {
        let bestEdge = available[0];
        let minAngle = getTurnAngle(curr.from, curr.to, bestEdge.to);
        for (let i = 1; i < available.length; i++) {
          const angle = getTurnAngle(curr.from, curr.to, available[i].to);
          if (angle < minAngle) {
            minAngle = angle;
            bestEdge = available[i];
          }
        }
        nextEdge = bestEdge;
      }
      edges.delete(`${nextEdge.k1}->${nextEdge.k2}`);
      curr = nextEdge;
      if (curr.k2 === quantizeCoord(ring[0])) {
        ring.push(curr.to);
        break;
      }
    }
    if (ring.length >= 4) {
      rawRings.push(ring);
    }
  }
  const exteriorRings = [];
  const holeRings = [];
  for (const ring of rawRings) {
    const signedExcess = getRingSignedExcess(ring);
    if (signedExcess > 0) {
      exteriorRings.push({ ring, area: signedExcess });
    } else if (signedExcess < 0) {
      holeRings.push(ring);
    }
  }
  if (exteriorRings.length === 0 && holeRings.length > 0) {
    const sorted = [...holeRings].sort(
      (a, b) => Math.abs(getRingSignedExcess(b)) - Math.abs(getRingSignedExcess(a))
    );
    exteriorRings.push({
      ring: sorted[0].slice().reverse(),
      area: Math.abs(getRingSignedExcess(sorted[0]))
    });
    holeRings.splice(holeRings.indexOf(sorted[0]), 1);
  }
  const polygons = exteriorRings.map(({ ring, area }) => ({
    exterior: ring.map((c) => [c.lng, c.lat]),
    holes: [],
    rawRing: ring,
    area
  }));
  for (const hole of holeRings) {
    const testPoint = getHoleTestPoint(hole);
    const holeCoords = hole.map((c) => [c.lng, c.lat]);
    const containing = polygons.filter((p) => isPointInSphericalRing(testPoint, p.rawRing));
    if (containing.length === 1) {
      containing[0].holes.push(holeCoords);
    } else if (containing.length > 1) {
      containing.sort((a, b) => a.area - b.area);
      containing[0].holes.push(holeCoords);
    } else if (polygons.length > 0) {
      polygons[0].holes.push(holeCoords);
    }
  }
  const coordinates = polygons.map((p) => [p.exterior, ...p.holes]);
  return {
    type: "MultiPolygon",
    coordinates
  };
}
function cellsToMultiPolygonFeature(cells, properties = {}, mode) {
  const geometry = cellsToMultiPolygon(cells, mode);
  return {
    type: "Feature",
    geometry,
    properties: {
      cellCount: cells.length,
      ...properties
    }
  };
}

// src/geojson.ts
function cellToGeoJSON(id) {
  validateCellId(id);
  const boundary = cellToBoundary(id);
  const unpacked = unpackTriHexId(id);
  const idStr = cellToString(id);
  const ring = boundary.map((c) => [c.lng, c.lat]);
  ring.push([boundary[0].lng, boundary[0].lat]);
  return {
    type: "Feature",
    id: idStr,
    geometry: {
      type: "Polygon",
      coordinates: [ring]
    },
    properties: {
      id: idStr,
      face: unpacked.face,
      resolution: unpacked.resolution,
      morton: unpacked.morton.toString(16),
      representation: "triangle"
    }
  };
}
function hexDualToGeoJSON(id) {
  validateCellId(id);
  const dual = getHexDual(id);
  const unpacked = unpackTriHexId(id);
  const idStr = cellToString(id);
  const ring = dual.boundary.map((c) => [c.lng, c.lat]);
  if (dual.boundary.length > 0) {
    ring.push([dual.boundary[0].lng, dual.boundary[0].lat]);
  }
  return {
    type: "Feature",
    id: idStr,
    geometry: {
      type: "Polygon",
      coordinates: [ring]
    },
    properties: {
      id: idStr,
      face: unpacked.face,
      resolution: unpacked.resolution,
      morton: unpacked.morton.toString(16),
      representation: "hexDual",
      degree: dual.degree,
      isPentagon: dual.isPentagon
    }
  };
}
function cellsToGeoJSON(ids, mode = "triangle") {
  const features = ids.map((id) => mode === "hexDual" ? hexDualToGeoJSON(id) : cellToGeoJSON(id));
  return {
    type: "FeatureCollection",
    features
  };
}

// src/predicates.ts
function coordKey(lat, lng) {
  let n = lng;
  while (n < -180) n += 360;
  while (n >= 180) n -= 360;
  return `${lat.toFixed(7)},${n.toFixed(7)}`;
}
function primalBoundariesSharePoint(a, b) {
  const bA = cellToBoundary(a);
  const bB = cellToBoundary(b);
  const setA = new Set(bA.map((c) => coordKey(c.lat, c.lng)));
  return bB.some((c) => setA.has(coordKey(c.lat, c.lng)));
}
function cellEquals(a, b) {
  validateCellId(a);
  validateCellId(b);
  return a === b;
}
function cellContains(a, b) {
  validateCellId(a);
  validateCellId(b);
  validateHomogeneousType(a, b);
  if (isDualCellId(a)) {
    validateSameResolution(a, b);
    return a === b;
  }
  if (a === b) return true;
  const ua = unpackTriHexId(a);
  const ub = unpackTriHexId(b);
  if (ua.resolution >= ub.resolution) {
    return false;
  }
  return cellToParent(b, ua.resolution) === a;
}
function cellWithin(a, b) {
  return cellContains(b, a);
}
function cellIntersects(a, b) {
  return cellContains(a, b) || cellContains(b, a);
}
function cellTouches(a, b) {
  validateCellId(a);
  validateCellId(b);
  validateHomogeneousType(a, b);
  if (cellIntersects(a, b)) {
    return false;
  }
  if (isDualCellId(a)) {
    validateSameResolution(a, b);
    return getHexNeighbors(a).includes(b);
  }
  const ua = unpackTriHexId(a);
  const ub = unpackTriHexId(b);
  if (ua.resolution === ub.resolution) {
    if (getCellNeighbors(a).includes(b)) {
      return true;
    }
    return primalBoundariesSharePoint(a, b);
  }
  const [coarse, coarseRes, fine, fineRes] = ua.resolution < ub.resolution ? [a, ua.resolution, b, ub.resolution] : [b, ub.resolution, a, ua.resolution];
  const fineNbs = getCellNeighbors(fine);
  for (const nb of fineNbs) {
    if (cellToParent(nb, coarseRes) === coarse) {
      return true;
    }
  }
  const range = cellToChildrenRange(coarse, fineRes);
  const coarseBounds = cellToBoundary(coarse);
  const fineBounds = cellToBoundary(fine);
  const coarseVerts = new Set(coarseBounds.map((c) => coordKey(c.lat, c.lng)));
  if (fineBounds.some((c) => coarseVerts.has(coordKey(c.lat, c.lng)))) {
    return true;
  }
  const fineNeighbors = getCellNeighbors(fine);
  for (const nb of fineNeighbors) {
    for (const nb2 of getCellNeighbors(nb)) {
      if (nb2 >= range.start && nb2 <= range.end && primalBoundariesSharePoint(nb2, fine)) {
        return true;
      }
    }
  }
  return false;
}
function cellDisjoint(a, b) {
  return !cellIntersects(a, b) && !cellTouches(a, b);
}
function cellSetsIntersect(setA, setB) {
  if (!Array.isArray(setA) || !Array.isArray(setB)) {
    throw new TypeError("cellSetsIntersect expects two arrays of TriHexId values");
  }
  if (setA.length === 0 || setB.length === 0) {
    return false;
  }
  for (const id of setA) validateCellId(id);
  for (const id of setB) validateCellId(id);
  validateHomogeneousType([...setA, ...setB]);
  if (isDualCellId(setA[0])) {
    const lookup = new Set(setB);
    for (const a of setA) {
      validateSameResolution(a, setB[0]);
      if (lookup.has(a)) return true;
    }
    return false;
  }
  const bSet = new Set(setB);
  const aSet = new Set(setA);
  for (const a of aSet) {
    if (bSet.has(a)) return true;
    const { resolution } = unpackTriHexId(a);
    for (let r = resolution - 1; r >= 0; r--) {
      if (bSet.has(cellToParent(a, r))) return true;
    }
  }
  for (const b of bSet) {
    const { resolution } = unpackTriHexId(b);
    for (let r = resolution - 1; r >= 0; r--) {
      if (aSet.has(cellToParent(b, r))) return true;
    }
  }
  return false;
}
function cellSetContainsCell(set, candidate) {
  validateCellId(candidate);
  if (!Array.isArray(set) || set.length === 0) {
    return false;
  }
  for (const id of set) {
    validateCellId(id);
  }
  validateHomogeneousType([...set, candidate]);
  if (isDualCellId(candidate)) {
    validateSameResolution(set[0], candidate);
    return set.includes(candidate);
  }
  const lookup = new Set(set);
  if (lookup.has(candidate)) return true;
  const { resolution } = unpackTriHexId(candidate);
  for (let r = resolution - 1; r >= 0; r--) {
    if (lookup.has(cellToParent(candidate, r))) return true;
  }
  return false;
}
function cellSetContains(outer, inner) {
  if (!Array.isArray(outer) || !Array.isArray(inner)) {
    throw new TypeError("cellSetContains expects two arrays of TriHexId values");
  }
  if (inner.length === 0) return true;
  if (outer.length === 0) return false;
  return inner.every((cell) => cellSetContainsCell(outer, cell));
}

// src/spacetime.ts
var GRANULARITY_MS = {
  "1s": 1000n,
  "10s": 10000n,
  "30s": 30000n,
  "1m": 60000n,
  "5m": 300000n,
  "15m": 900000n,
  "1h": 3600000n,
  "1d": 86400000n
};
var SPACETIME_BIT_LAYOUT = {
  TAG_MASK: 0x3n << 61n,
  TAG_VALUE: 0x3n << 61n,
  FACE_SHIFT: 56n,
  FACE_MASK: 0x1fn,
  RES_SHIFT: 52n,
  RES_MASK: 0x0fn,
  MORTON_SHIFT: 30n,
  MORTON_MASK: (1n << 22n) - 1n,
  BUCKET_MASK: (1n << 30n) - 1n,
  MAX_PACKED_RESOLUTION: 11,
  MAX_PACKED_BUCKET: (1n << 30n) - 1n
};
var INT128_HEX_RE = /^(0x)?[0-9a-fA-F]{1,32}$/;
var UINT64_MASK = (1n << 64n) - 1n;
function resolveGranularityMs(granularity) {
  const ms = GRANULARITY_MS[granularity];
  if (ms === void 0) {
    throw new TypeError(`Unsupported time granularity "${String(granularity)}"`);
  }
  return ms;
}
function toTimestampMs(ts) {
  const ms = ts instanceof Date ? ts.getTime() : ts;
  if (typeof ms !== "number" || !Number.isFinite(ms)) {
    throw new TypeError(
      `Timestamp must be a finite number (Unix ms) or Date. Received ${String(ts)}`
    );
  }
  return BigInt(Math.floor(ms));
}
function timeBucket(ts, granularity, epochOffsetMs = 0) {
  const stepMs = resolveGranularityMs(granularity);
  const rawMs = toTimestampMs(ts);
  if (!Number.isFinite(epochOffsetMs) || epochOffsetMs < 0) {
    throw new RangeError(
      `epochOffsetMs must be a finite non-negative number. Received ${epochOffsetMs}`
    );
  }
  const adjusted = rawMs - BigInt(Math.floor(epochOffsetMs));
  if (adjusted < 0n) {
    throw new RangeError(`Timestamp ${rawMs} ms precedes epochOffsetMs ${epochOffsetMs} ms`);
  }
  return adjusted / stepMs;
}
function bucketStartMs(bucket, granularity, epochOffsetMs = 0) {
  if (typeof bucket !== "bigint" || bucket < 0n) {
    throw new RangeError(`Bucket must be a non-negative bigint. Received ${String(bucket)}`);
  }
  const stepMs = resolveGranularityMs(granularity);
  return Number(bucket * stepMs + BigInt(Math.floor(epochOffsetMs)));
}
function isPackedSpaceTimeKey(id) {
  return typeof id === "bigint" && id >= 0n && (id & 1n << 63n) === 0n && (id & SPACETIME_BIT_LAYOUT.TAG_MASK) === SPACETIME_BIT_LAYOUT.TAG_VALUE;
}
function toSpaceTimeKey(cell, ts, granularity, scheme = "composite", options = {}) {
  validateCellId(cell);
  const bucket = timeBucket(ts, granularity, options.epochOffsetMs ?? 0);
  if (scheme === "composite") {
    return { cell, bucket };
  }
  if (scheme === "int128") {
    if (bucket > UINT64_MASK) {
      throw new RangeError(`Time bucket ${bucket} exceeds 64-bit unsigned range for int128 scheme`);
    }
    return cell << 64n | bucket;
  }
  if (scheme === "packed64") {
    if (isDualCellId(cell)) {
      throw new TypeError("packed64 SpaceTimeKey supports primal triangle cells only (res <= 11)");
    }
    const { face, resolution, morton } = unpackTriHexId(cell);
    if (resolution > SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION) {
      throw new RangeError(
        `packed64 SpaceTimeKey requires resolution <= ${SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION} (received ${resolution})`
      );
    }
    if (bucket > SPACETIME_BIT_LAYOUT.MAX_PACKED_BUCKET) {
      throw new RangeError(
        `Time bucket ${bucket} exceeds 30-bit capacity (${SPACETIME_BIT_LAYOUT.MAX_PACKED_BUCKET}) for packed64 scheme; use a coarser granularity or epochOffsetMs`
      );
    }
    return SPACETIME_BIT_LAYOUT.TAG_VALUE | BigInt(face) << SPACETIME_BIT_LAYOUT.FACE_SHIFT | BigInt(resolution) << SPACETIME_BIT_LAYOUT.RES_SHIFT | morton << SPACETIME_BIT_LAYOUT.MORTON_SHIFT | bucket;
  }
  throw new TypeError(`Unsupported SpaceTimeKey scheme "${String(scheme)}"`);
}
function fromSpaceTimeKey(key, scheme = "composite") {
  if (scheme === "composite") {
    if (!key || typeof key !== "object") {
      throw new TypeError("Expected a CompositeSpaceTimeKey object { cell, bucket }");
    }
    validateCellId(key.cell);
    if (typeof key.bucket !== "bigint" || key.bucket < 0n) {
      throw new RangeError(`Invalid time bucket ${String(key.bucket)}`);
    }
    return { cell: key.cell, bucket: key.bucket };
  }
  if (typeof key !== "bigint" || key < 0n) {
    throw new TypeError(`Expected a non-negative bigint for "${scheme}" SpaceTimeKey`);
  }
  if (scheme === "int128") {
    const cell = key >> 64n;
    const bucket = key & UINT64_MASK;
    validateCellId(cell);
    return { cell, bucket };
  }
  if (scheme === "packed64") {
    if (!isPackedSpaceTimeKey(key)) {
      throw new RangeError(
        `Value 0x${key.toString(16)} is not a valid packed64 SpaceTimeKey (bits 61\u201362 must be 11, bit 63 must be 0)`
      );
    }
    const face = Number(key >> SPACETIME_BIT_LAYOUT.FACE_SHIFT & SPACETIME_BIT_LAYOUT.FACE_MASK);
    const resolution = Number(
      key >> SPACETIME_BIT_LAYOUT.RES_SHIFT & SPACETIME_BIT_LAYOUT.RES_MASK
    );
    const morton = key >> SPACETIME_BIT_LAYOUT.MORTON_SHIFT & SPACETIME_BIT_LAYOUT.MORTON_MASK;
    const bucket = key & SPACETIME_BIT_LAYOUT.BUCKET_MASK;
    if (face >= 20) {
      throw new RangeError(`packed64 SpaceTimeKey has invalid face ${face} (must be 0..19)`);
    }
    if (resolution > SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION) {
      throw new RangeError(
        `packed64 SpaceTimeKey has invalid resolution ${resolution} (must be 0..${SPACETIME_BIT_LAYOUT.MAX_PACKED_RESOLUTION})`
      );
    }
    const cell = BigInt(face) << 58n | BigInt(resolution) << 54n | morton;
    validateCellId(cell);
    return { cell, bucket };
  }
  throw new TypeError(`Unsupported SpaceTimeKey scheme "${String(scheme)}"`);
}
function spaceTimeKeyToHex(key128) {
  fromSpaceTimeKey(key128, "int128");
  return key128.toString(16).padStart(32, "0");
}
function hexToSpaceTimeKey(hexStr) {
  if (typeof hexStr !== "string" || !INT128_HEX_RE.test(hexStr.trim())) {
    throw new TypeError(`Invalid 128-bit SpaceTimeKey hex string: "${String(hexStr)}"`);
  }
  const clean = hexStr.trim();
  const key = BigInt(clean.startsWith("0x") ? clean : `0x${clean}`);
  fromSpaceTimeKey(key, "int128");
  return key;
}
function spaceTimeRange(cell, targetResolution, tStart, tEnd, granularity, scheme = "composite", options = {}) {
  validateCellId(cell);
  validateResolution(targetResolution);
  const bucketStart = timeBucket(tStart, granularity, options.epochOffsetMs ?? 0);
  const bucketEnd = timeBucket(tEnd, granularity, options.epochOffsetMs ?? 0);
  if (bucketEnd < bucketStart) {
    throw new RangeError(`tEnd bucket (${bucketEnd}) must be >= tStart bucket (${bucketStart})`);
  }
  if (scheme === "composite") {
    const cellRange = cellToChildrenRange(cell, targetResolution);
    return { scheme: "composite", cellRange, bucketStart, bucketEnd };
  }
  const start = toSpaceTimeKey(cell, tStart, granularity, scheme, options);
  const end = toSpaceTimeKey(cell, tEnd, granularity, scheme, options);
  return { scheme, start, end };
}
function formatSpaceTimeRedisKey(cityId, cellId, bucket, shardResolution = DEFAULT_SHARD_RESOLUTION) {
  validateCellId(cellId);
  if (typeof bucket !== "bigint" || bucket < 0n) {
    throw new RangeError(`Bucket must be a non-negative bigint. Received ${String(bucket)}`);
  }
  const shard = getSpatialShard(cellId, shardResolution);
  return `{${cityId}:${shard}}:st:${cellToString(cellId)}:${bucket.toString(10)}`;
}

// src/trajectory.ts
var MAGIC = 84;
var VERSION = 1;
var FLAG_DUAL = 1;
var BitWriter = class {
  bytes = [];
  current = 0;
  bitCount = 0;
  writeBits(value, bits) {
    for (let i = bits - 1; i >= 0; i--) {
      this.current = this.current << 1 | value >>> i & 1;
      this.bitCount++;
      if (this.bitCount === 8) {
        this.bytes.push(this.current);
        this.current = 0;
        this.bitCount = 0;
      }
    }
  }
  writeUint64(value) {
    this.writeBits(Number(value >> 32n & 0xffffffffn), 32);
    this.writeBits(Number(value & 0xffffffffn), 32);
  }
  finish() {
    if (this.bitCount > 0) {
      this.bytes.push(this.current << 8 - this.bitCount);
    }
    return Uint8Array.from(this.bytes);
  }
};
var BitReader = class {
  constructor(data, startOffset) {
    this.data = data;
    this.bytePos = startOffset;
  }
  data;
  bytePos = 0;
  bitPos = 0;
  readBits(bits) {
    let val = 0;
    for (let i = 0; i < bits; i++) {
      if (this.bytePos >= this.data.length) {
        throw new RangeError("Unexpected end of trajectory bitstream");
      }
      const bit = this.data[this.bytePos] >>> 7 - this.bitPos & 1;
      val = val << 1 | bit;
      this.bitPos++;
      if (this.bitPos === 8) {
        this.bitPos = 0;
        this.bytePos++;
      }
    }
    return val >>> 0;
  }
  readUint64() {
    const hi = BigInt(this.readBits(32));
    const lo = BigInt(this.readBits(32));
    return hi << 32n | lo;
  }
  alignedOffset() {
    return this.bitPos === 0 ? this.bytePos : this.bytePos + 1;
  }
};
function writeVarint(out, value) {
  if (value < 0n) {
    throw new RangeError(`Expected non-negative varint value, received ${value}`);
  }
  let v = value;
  while (v >= 0x80n) {
    out.push(Number(v & 0x7fn | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
}
function writeZigZagVarint(out, value) {
  const zz = value >= 0n ? value << 1n : (-value << 1n) - 1n;
  writeVarint(out, zz);
}
function readVarint(buf, state) {
  let result = 0n;
  let shift = 0n;
  while (true) {
    if (state.pos >= buf.length) {
      throw new RangeError("Unexpected end of trajectory varint stream");
    }
    const byte = buf[state.pos++];
    result |= BigInt(byte & 127) << shift;
    if ((byte & 128) === 0) {
      return result;
    }
    shift += 7n;
  }
}
function readZigZagVarint(buf, state) {
  const zz = readVarint(buf, state);
  return (zz & 1n) === 0n ? zz >> 1n : -((zz >> 1n) + 1n);
}
function encodePoint2(lat, lng, resolution, mode) {
  if (mode === "hexDual") {
    return latLngToDualCell(lat, lng, resolution);
  }
  const vec = geoToVector3D(lat, lng);
  const proj = projectToFace(vec);
  const { morton } = barycentricToMorton(proj.u, proj.v, resolution);
  return packTriHexId(proj.face, resolution, morton);
}
function pointsToRuns(points, resolution, mode, interpolate) {
  const runs = [];
  const pushCell = (cell, t) => {
    const last = runs[runs.length - 1];
    if (last && last.cell === cell) {
      if (t > last.tExit) last.tExit = t;
      if (t < last.tEnter) last.tEnter = t;
    } else {
      runs.push({ cell, tEnter: t, tExit: t });
    }
  };
  const cellRadius = getResolutionCellRadius(resolution);
  const stepMeters = Math.max(2, cellRadius * 0.4);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    validateCoordinates(p.lat, p.lng);
    if (typeof p.t !== "number" || !Number.isFinite(p.t) || p.t < 0) {
      throw new RangeError(`Trajectory timestamp must be finite and non-negative. Received ${p.t}`);
    }
    if (interpolate && i > 0) {
      const prev = points[i - 1];
      const dist = geodesicDistance({ lat: prev.lat, lng: prev.lng }, { lat: p.lat, lng: p.lng });
      const steps = Math.min(2e3, Math.floor(dist / stepMeters));
      if (steps > 1) {
        const v0 = geoToVector3D(prev.lat, prev.lng);
        const v1 = geoToVector3D(p.lat, p.lng);
        for (let s = 1; s < steps; s++) {
          const frac = s / steps;
          const v = slerp(v0, v1, frac);
          const len = Math.hypot(v[0], v[1], v[2]);
          const lat = Math.asin(Math.max(-1, Math.min(1, v[2] / len))) * (180 / Math.PI);
          const lng = Math.atan2(v[1] / len, v[0] / len) * (180 / Math.PI);
          const tInterp = Math.round(prev.t + (p.t - prev.t) * frac);
          pushCell(encodePoint2(lat, lng, resolution, mode), tInterp);
        }
      }
    }
    pushCell(encodePoint2(p.lat, p.lng, resolution, mode), Math.round(p.t));
  }
  return runs;
}
function compressRuns(runs) {
  if (!Array.isArray(runs) || runs.length === 0) {
    throw new RangeError("compressRuns requires a non-empty array of TrajectoryRun values");
  }
  const first = runs[0];
  validateCellId(first.cell);
  const isDual = isDualCellId(first.cell);
  const res = Number(first.cell >> 54n & 0x0fn);
  const symbolBits = isDual ? 3 : 2;
  const escapeSymbol = isDual ? 6 : 3;
  const header = [MAGIC, VERSION, isDual ? FLAG_DUAL : 0, res];
  const cellBytes = new Uint8Array(8);
  new DataView(cellBytes.buffer).setBigUint64(0, first.cell, false);
  header.push(...cellBytes);
  writeVarint(header, BigInt(Math.round(first.tEnter)));
  writeVarint(header, BigInt(runs.length));
  const bitWriter = new BitWriter();
  const timeBytes = [];
  writeVarint(timeBytes, BigInt(Math.round(first.tExit - first.tEnter)));
  for (let i = 1; i < runs.length; i++) {
    const prev = runs[i - 1];
    const curr = runs[i];
    validateCellId(curr.cell);
    const nbs = isDual ? getHexNeighbors(prev.cell) : getCellNeighbors(prev.cell);
    const edgeIdx = nbs.indexOf(curr.cell);
    if (edgeIdx >= 0 && edgeIdx < escapeSymbol) {
      bitWriter.writeBits(edgeIdx, symbolBits);
    } else {
      bitWriter.writeBits(escapeSymbol, symbolBits);
      bitWriter.writeUint64(curr.cell);
    }
    const gap = BigInt(Math.round(curr.tEnter - prev.tExit));
    const dwell = BigInt(Math.round(curr.tExit - curr.tEnter));
    writeZigZagVarint(timeBytes, gap);
    writeVarint(timeBytes, dwell);
  }
  const streamBytes = bitWriter.finish();
  const out = new Uint8Array(header.length + streamBytes.length + timeBytes.length);
  out.set(header, 0);
  out.set(streamBytes, header.length);
  out.set(timeBytes, header.length + streamBytes.length);
  return out;
}
function encodeTrajectory(points, resolution, options = {}) {
  if (!Array.isArray(points) || points.length === 0) {
    throw new RangeError("encodeTrajectory requires a non-empty array of TrajectoryPoint values");
  }
  validateResolution(resolution);
  const mode = options.mode ?? "triangle";
  const interpolate = options.interpolate ?? true;
  const runs = pointsToRuns(points, resolution, mode, interpolate);
  return compressRuns(runs);
}
function decodeTrajectory(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 14) {
    throw new RangeError("Invalid trajectory buffer: too short");
  }
  if (bytes[0] !== MAGIC) {
    throw new Error(`Invalid trajectory magic byte: 0x${bytes[0].toString(16)} (expected 0x54)`);
  }
  if (bytes[1] !== VERSION) {
    throw new Error(`Unsupported trajectory format version: ${bytes[1]} (expected ${VERSION})`);
  }
  const isDual = (bytes[2] & FLAG_DUAL) !== 0;
  const symbolBits = isDual ? 3 : 2;
  const escapeSymbol = isDual ? 6 : 3;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const startCell = view.getBigUint64(4, false);
  validateCellId(startCell);
  const state = { pos: 12 };
  const t0 = Number(readVarint(bytes, state));
  const runCount = Number(readVarint(bytes, state));
  if (runCount <= 0) {
    throw new RangeError(`Invalid trajectory runCount: ${runCount}`);
  }
  const reader = new BitReader(bytes, state.pos);
  const cells = [startCell];
  for (let i = 1; i < runCount; i++) {
    const sym = reader.readBits(symbolBits);
    if (sym === escapeSymbol) {
      const jump = reader.readUint64();
      validateCellId(jump);
      cells.push(jump);
    } else {
      const nbs = isDual ? getHexNeighbors(cells[i - 1]) : getCellNeighbors(cells[i - 1]);
      if (sym >= nbs.length) {
        throw new RangeError(
          `Invalid neighbor chain index ${sym} for cell 0x${cells[i - 1].toString(16)}`
        );
      }
      cells.push(nbs[sym]);
    }
  }
  const timeState = { pos: reader.alignedOffset() };
  const dwell0 = Number(readVarint(bytes, timeState));
  const runs = [{ cell: cells[0], tEnter: t0, tExit: t0 + dwell0 }];
  for (let i = 1; i < runCount; i++) {
    const gap = Number(readZigZagVarint(bytes, timeState));
    const dwell = Number(readVarint(bytes, timeState));
    const tEnter = runs[i - 1].tExit + gap;
    runs.push({ cell: cells[i], tEnter, tExit: tEnter + dwell });
  }
  return runs;
}
function routeToGeoPoints(route, timestampsMs) {
  if (route.length !== timestampsMs.length) {
    throw new RangeError("route and timestampsMs must have the same length");
  }
  return route.map((c, i) => ({ lat: c.lat, lng: c.lng, t: timestampsMs[i] }));
}

// src/zone-id.ts
var TRIHEX_ZONE_URI_PREFIX = "urn:ogc:dggrs:trihex:";
var PRIMAL_ZONE_RE = /^T-(\d{1,2})-(\d{1,2})-([0-9a-f]+)$/i;
var DUAL_ZONE_RE = /^H-(\d{1,2})-(\d{1,2})-(\d+)-(\d+)$/;
function cellToZoneId(id) {
  validateCellId(id);
  if (isDualCellId(id)) {
    const { face: face2, resolution: resolution2, I, J } = unpackDualCellId(id);
    const can = getCanonicalVertex(face2, resolution2, I, J);
    return `H-${can.face}-${resolution2}-${can.I}-${can.J}`;
  }
  const { face, resolution, morton } = unpackTriHexId(id);
  return `T-${face}-${resolution}-${morton.toString(16)}`;
}
function zoneIdToCell(zoneId) {
  if (typeof zoneId !== "string" || !zoneId.trim()) {
    throw new TypeError(`Expected non-empty zoneId string, received ${typeof zoneId}`);
  }
  const clean = zoneId.trim();
  const pMatch = PRIMAL_ZONE_RE.exec(clean);
  if (pMatch) {
    const face = Number(pMatch[1]);
    const res = Number(pMatch[2]);
    const morton = BigInt(`0x${pMatch[3]}`);
    return packTriHexId(face, res, morton);
  }
  const dMatch = DUAL_ZONE_RE.exec(clean);
  if (dMatch) {
    const face = Number(dMatch[1]);
    const res = Number(dMatch[2]);
    const I = Number(dMatch[3]);
    const J = Number(dMatch[4]);
    const can = getCanonicalVertex(face, res, I, J);
    const id = packDualCellId(can.face, res, can.I, can.J);
    validateCellId(id);
    return id;
  }
  throw new Error(`Invalid TriHex zoneId format: "${zoneId}"`);
}
function cellToZoneURI(id) {
  return `${TRIHEX_ZONE_URI_PREFIX}${cellToZoneId(id)}`;
}
function zoneURIToCell(uri) {
  if (typeof uri !== "string" || !uri.startsWith(TRIHEX_ZONE_URI_PREFIX)) {
    throw new Error(
      `Invalid TriHex zone URI "${String(uri)}" (expected prefix "${TRIHEX_ZONE_URI_PREFIX}")`
    );
  }
  return zoneIdToCell(uri.slice(TRIHEX_ZONE_URI_PREFIX.length));
}

// src/routing.ts
var TopologyRoutingProvider = class {
  constructor(topology) {
    this.topology = topology;
  }
  topology;
  async getRouteCost(origin, destination, _options) {
    const fromPos = this.topology.locate(origin);
    const toPos = this.topology.locate(destination);
    const localSpeedMps = 30 * 1e3 / 3600;
    if (fromPos.roadId === toPos.roadId) {
      const localDist = geodesicDistance(origin, destination);
      const localDuration = localDist / localSpeedMps;
      return {
        distanceMeters: Math.round(localDist),
        durationSeconds: Math.round(localDuration),
        roadVersion: this.topology.version,
        trafficTimestamp: Date.now()
      };
    }
    const cost = this.topology.estimateCost(fromPos, toPos);
    if (cost.durationSeconds === Infinity) {
      throw new Error(
        `Unreachable: no connected road path between locations on version ${this.topology.version}`
      );
    }
    const accessDist = geodesicDistance(origin, fromPos.coordinate);
    const egressDist = geodesicDistance(toPos.coordinate, destination);
    const totalDist = accessDist + cost.distanceMeters + egressDist;
    const totalDuration = accessDist / localSpeedMps + cost.durationSeconds + egressDist / localSpeedMps;
    return {
      distanceMeters: Math.round(totalDist),
      durationSeconds: Math.round(totalDuration),
      roadVersion: cost.roadVersion,
      trafficTimestamp: Date.now()
    };
  }
  async getRouteMatrix(origins, destinations, _options) {
    const rows = [];
    for (let o = 0; o < origins.length; o++) {
      const row = [];
      const fromPos = this.topology.locate(origins[o]);
      for (let d = 0; d < destinations.length; d++) {
        const toPos = this.topology.locate(destinations[d]);
        const cost = this.topology.estimateCost(fromPos, toPos);
        if (cost.durationSeconds === Infinity) {
          row.push({
            originIndex: o,
            destinationIndex: d,
            distanceMeters: -1,
            durationSeconds: -1,
            status: "NO_ROUTE"
          });
        } else {
          row.push({
            originIndex: o,
            destinationIndex: d,
            distanceMeters: cost.distanceMeters,
            durationSeconds: cost.durationSeconds,
            status: "OK"
          });
        }
      }
      rows.push(row);
    }
    return {
      rows,
      roadVersion: this.topology.version,
      trafficTimestamp: Date.now()
    };
  }
};
var SimulatedRoadRoutingProvider = class {
  constructor(detourFactor = 1.35, speedKmh = 30) {
    this.detourFactor = detourFactor;
    this.speedKmh = speedKmh;
  }
  detourFactor;
  speedKmh;
  async getRouteCost(origin, destination, _options) {
    const geo = geodesicDistance(origin, destination);
    const roadDist = geo * this.detourFactor;
    const speedMps = this.speedKmh * 1e3 / 3600;
    const duration = roadDist / speedMps;
    return {
      distanceMeters: Math.round(roadDist),
      durationSeconds: Math.round(duration),
      roadVersion: "simulated-v1",
      trafficTimestamp: Date.now()
    };
  }
};

// src/topology.ts
var VersionedRoadGraph = class {
  _version;
  nodes = /* @__PURE__ */ new Map();
  edges = /* @__PURE__ */ new Map();
  adjacency = /* @__PURE__ */ new Map();
  constructor(initialVersion = "v1.0.0") {
    this._version = initialVersion;
  }
  get version() {
    return this._version;
  }
  addNode(nodeId, coord) {
    this.nodes.set(nodeId, { ...coord });
    if (!this.adjacency.has(nodeId)) {
      this.adjacency.set(nodeId, []);
    }
  }
  addEdge(fromNodeId, toNodeId, options = {}) {
    const fromCoord = this.nodes.get(fromNodeId);
    const toCoord = this.nodes.get(toNodeId);
    if (!fromCoord || !toCoord) {
      throw new Error(`Both nodes ${fromNodeId} and ${toNodeId} must exist in graph`);
    }
    const dist = options.distanceMeters ?? geodesicDistance(fromCoord, toCoord);
    const speedMps = (options.freeFlowSpeedKmh ?? 40) * 1e3 / 3600;
    const edgeId = `${fromNodeId}->${toNodeId}`;
    const edge = {
      fromNodeId,
      toNodeId,
      distanceMeters: dist,
      freeFlowSpeedMps: speedMps,
      isClosed: options.isClosed ?? false
    };
    this.edges.set(edgeId, edge);
    this.adjacency.get(fromNodeId).push(edge);
    return edgeId;
  }
  setEdgeClosure(fromNodeId, toNodeId, isClosed, newVersion) {
    const edgeId = `${fromNodeId}->${toNodeId}`;
    const edge = this.edges.get(edgeId);
    if (edge) {
      edge.isClosed = isClosed;
    }
    this._version = newVersion ?? `v${Date.now()}`;
  }
  locate(point) {
    let bestNode = "";
    let minDist = Infinity;
    for (const [id, coord2] of this.nodes.entries()) {
      const dist = geodesicDistance(point, coord2);
      if (dist < minDist) {
        minDist = dist;
        bestNode = id;
      }
    }
    const coord = this.nodes.get(bestNode) ?? point;
    return {
      roadId: bestNode,
      coordinate: coord
    };
  }
  reachable(from, to) {
    const cost = this.estimateCost(from, to);
    if (cost.durationSeconds === Infinity) {
      return { reachable: false, reason: "No connected path or barrier closure" };
    }
    return { reachable: true };
  }
  estimateCost(from, to) {
    if (from.roadId === to.roadId) {
      return { distanceMeters: 0, durationSeconds: 0, roadVersion: this._version };
    }
    const dists = /* @__PURE__ */ new Map();
    const times = /* @__PURE__ */ new Map();
    const visited = /* @__PURE__ */ new Set();
    for (const nodeId of this.nodes.keys()) {
      dists.set(nodeId, Infinity);
      times.set(nodeId, Infinity);
    }
    times.set(from.roadId, 0);
    dists.set(from.roadId, 0);
    while (true) {
      let closestNode = null;
      let minTime = Infinity;
      for (const [nodeId, time] of times.entries()) {
        if (!visited.has(nodeId) && time < minTime) {
          minTime = time;
          closestNode = nodeId;
        }
      }
      if (!closestNode || minTime === Infinity) break;
      if (closestNode === to.roadId) break;
      visited.add(closestNode);
      const outgoing = this.adjacency.get(closestNode) ?? [];
      for (const edge of outgoing) {
        if (edge.isClosed || visited.has(edge.toNodeId)) continue;
        const traverseTime = edge.distanceMeters / edge.freeFlowSpeedMps;
        const newTime = minTime + traverseTime;
        const newDist = dists.get(closestNode) + edge.distanceMeters;
        if (newTime < times.get(edge.toNodeId)) {
          times.set(edge.toNodeId, newTime);
          dists.set(edge.toNodeId, newDist);
        }
      }
    }
    const durationSeconds = times.get(to.roadId) ?? Infinity;
    const distanceMeters = dists.get(to.roadId) ?? Infinity;
    return {
      distanceMeters,
      durationSeconds,
      roadVersion: this._version
    };
  }
};

// src/candidate-recall.ts
async function evaluateCandidateRecall(scenarioName, topology, drivers, pickup, pickupCellId, cityId = "lagos") {
  const pickupPos = topology.locate(pickup);
  const groundTruthScored = [];
  const costCache = /* @__PURE__ */ new Map();
  const localSpeedMps = 30 * 1e3 / 3600;
  for (const drv of drivers) {
    const drvCoord = { lat: drv.lat, lng: drv.lng };
    const drvPos = topology.locate(drvCoord);
    if (drvPos.roadId === pickupPos.roadId) {
      const localDist = geodesicDistance(drvCoord, pickup);
      const localDuration = localDist / localSpeedMps;
      groundTruthScored.push({
        driverId: drv.driverId,
        durationSeconds: localDuration,
        distanceMeters: localDist
      });
      continue;
    }
    const pairKey = `${drvPos.roadId}->${pickupPos.roadId}`;
    let cost = costCache.get(pairKey);
    if (!cost) {
      cost = topology.estimateCost(drvPos, pickupPos);
      costCache.set(pairKey, cost);
    }
    if (cost.durationSeconds !== Infinity) {
      const accessDist = geodesicDistance(drvCoord, drvPos.coordinate);
      const egressDist = geodesicDistance(pickupPos.coordinate, pickup);
      const totalDist = accessDist + cost.distanceMeters + egressDist;
      const totalDuration = accessDist / localSpeedMps + cost.durationSeconds + egressDist / localSpeedMps;
      groundTruthScored.push({
        driverId: drv.driverId,
        durationSeconds: totalDuration,
        distanceMeters: totalDist
      });
    }
  }
  groundTruthScored.sort((a, b) => a.durationSeconds - b.durationSeconds);
  const routingProvider = new TopologyRoutingProvider(topology);
  const dispatchEngine = new DispatchEngine({
    routeCostProvider: routingProvider,
    tier1CandidateLimit: 500,
    tier2CandidateLimit: 100,
    maxCellsPerSearch: 256,
    maxDriversPerCell: 500
  });
  for (const drv of drivers) {
    await dispatchEngine.updateDriverPosition(drv);
  }
  const candidates = await dispatchEngine.findCandidates({
    pickup,
    pickupCellId,
    cityId,
    initialRadius: 1,
    maxRadius: 6,
    maxResults: 100
  });
  const retrievedDriverIds = new Set(candidates.map((c) => c.driverId));
  const calcRecallAtK = (k) => {
    const topK = groundTruthScored.slice(0, k);
    if (topK.length === 0) return 1;
    let found = 0;
    for (const item of topK) {
      if (retrievedDriverIds.has(item.driverId)) {
        found++;
      }
    }
    return found / topK.length;
  };
  const bestDriver = groundTruthScored[0];
  let mrr = 0;
  if (bestDriver) {
    const idx = candidates.findIndex((c) => c.driverId === bestDriver.driverId);
    if (idx !== -1) {
      mrr = 1 / (idx + 1);
    }
  }
  const trihexBest = candidates[0];
  const etaRegretSeconds = trihexBest && bestDriver ? Math.max(0, trihexBest.finalScore - bestDriver.durationSeconds) : 0;
  const relativeEtaRegretPct = bestDriver && bestDriver.durationSeconds > 0 ? etaRegretSeconds / bestDriver.durationSeconds * 100 : 0;
  const top5 = groundTruthScored.slice(0, 5);
  const falseNegativeCount = top5.filter((item) => !retrievedDriverIds.has(item.driverId)).length;
  const metrics = {
    scenarioName,
    totalFleetSize: drivers.length,
    retrievedCount: candidates.length,
    recallAt1: calcRecallAtK(1),
    recallAt5: calcRecallAtK(5),
    recallAt10: calcRecallAtK(10),
    recallAt25: calcRecallAtK(25),
    recallAt50: calcRecallAtK(50),
    recallAt100: calcRecallAtK(100),
    mrr,
    etaRegretSeconds,
    relativeEtaRegretPct,
    falseNegativeCount
  };
  return {
    metrics,
    groundTruthTop5: groundTruthScored.slice(0, 5),
    trihexTop5: candidates.slice(0, 5).map((c) => ({
      driverId: c.driverId,
      durationSeconds: c.finalScore,
      rank: c.rank
    }))
  };
}
function createRiverBarrierTopology() {
  const graph = new VersionedRoadGraph("river-barrier-v1");
  graph.addNode("island_1", { lat: 6.45, lng: 3.42 });
  graph.addNode("island_2", { lat: 6.455, lng: 3.425 });
  graph.addNode("island_3", { lat: 6.46, lng: 3.43 });
  graph.addNode("mainland_1", { lat: 6.48, lng: 3.42 });
  graph.addNode("mainland_2", { lat: 6.485, lng: 3.425 });
  graph.addNode("mainland_3", { lat: 6.49, lng: 3.43 });
  graph.addNode("bridge_south", { lat: 6.46, lng: 3.35 });
  graph.addNode("bridge_north", { lat: 6.48, lng: 3.35 });
  graph.addEdge("island_1", "island_2", { freeFlowSpeedKmh: 40 });
  graph.addEdge("island_2", "island_1", { freeFlowSpeedKmh: 40 });
  graph.addEdge("island_2", "island_3", { freeFlowSpeedKmh: 40 });
  graph.addEdge("island_3", "island_2", { freeFlowSpeedKmh: 40 });
  graph.addEdge("island_1", "bridge_south", { distanceMeters: 8e3, freeFlowSpeedKmh: 60 });
  graph.addEdge("bridge_south", "island_1", { distanceMeters: 8e3, freeFlowSpeedKmh: 60 });
  graph.addEdge("mainland_1", "mainland_2", { freeFlowSpeedKmh: 40 });
  graph.addEdge("mainland_2", "mainland_1", { freeFlowSpeedKmh: 40 });
  graph.addEdge("mainland_2", "mainland_3", { freeFlowSpeedKmh: 40 });
  graph.addEdge("mainland_3", "mainland_2", { freeFlowSpeedKmh: 40 });
  graph.addEdge("mainland_1", "bridge_north", { distanceMeters: 8e3, freeFlowSpeedKmh: 60 });
  graph.addEdge("bridge_north", "mainland_1", { distanceMeters: 8e3, freeFlowSpeedKmh: 60 });
  graph.addEdge("bridge_south", "bridge_north", { distanceMeters: 2500, freeFlowSpeedKmh: 70 });
  graph.addEdge("bridge_north", "bridge_south", { distanceMeters: 2500, freeFlowSpeedKmh: 70 });
  return {
    topology: graph,
    pickup: { lat: 6.455, lng: 3.425 },
    bridgeNode: "bridge_south"
  };
}
function createHighwayTopology() {
  const graph = new VersionedRoadGraph("highway-v1");
  graph.addNode("hw_0", { lat: 6.5, lng: 3.3 });
  graph.addNode("hw_1", { lat: 6.53, lng: 3.33 });
  graph.addNode("hw_2", { lat: 6.56, lng: 3.36 });
  graph.addNode("hw_3", { lat: 6.59, lng: 3.39 });
  graph.addEdge("hw_0", "hw_1", { freeFlowSpeedKmh: 100 });
  graph.addEdge("hw_1", "hw_2", { freeFlowSpeedKmh: 100 });
  graph.addEdge("hw_2", "hw_3", { freeFlowSpeedKmh: 100 });
  graph.addNode("local_1", { lat: 6.585, lng: 3.385 });
  graph.addNode("local_2", { lat: 6.588, lng: 3.388 });
  graph.addNode("pickup", { lat: 6.592, lng: 3.392 });
  graph.addEdge("hw_3", "pickup", { distanceMeters: 400, freeFlowSpeedKmh: 40 });
  graph.addEdge("local_1", "local_2", { distanceMeters: 800, freeFlowSpeedKmh: 15 });
  graph.addEdge("local_2", "pickup", { distanceMeters: 800, freeFlowSpeedKmh: 15 });
  return {
    topology: graph,
    pickup: { lat: 6.592, lng: 3.392 }
  };
}

// src/index.ts
var TriHex = class {
  /**
   * Convert geographic coordinates (latitude, longitude) to a 64-bit TriHexId
   * at the specified resolution (0 to 15).
   */
  static latLngToCell(lat, lng, resolution, topoCluster = 0) {
    validateCoordinates(lat, lng);
    validateResolution(resolution);
    if (!Number.isInteger(topoCluster) || topoCluster < 0 || topoCluster > 4095) {
      throw new RangeError(
        `Topology cluster ID ${topoCluster} is invalid. Must be an integer between 0 and 4095`
      );
    }
    projectGeoToFaceScratch(lat, lng);
    const face = PROJ_SCRATCH[0];
    const mortonNum = barycentricToMortonInt(PROJ_SCRATCH[1], PROJ_SCRATCH[2], resolution);
    const cellId = PRIMAL_PREFIX[face * 16 + resolution] | BigInt(mortonNum);
    if (topoCluster !== 0) {
      defaultTopologyRegistry.setCluster(cellId, topoCluster);
    }
    return cellId;
  }
  /**
   * Batch-encodes interleaved `[lat0, lng0, lat1, lng1, ...]` coordinates into a `BigInt64Array`
   * of validated primal TriHexIds with zero per-point object allocations.
   */
  static latLngsToCells(coords, resolution, out) {
    return latLngsToCells(coords, resolution, out);
  }
  /**
   * Batch-decodes primal or dual TriHexIds into interleaved `[lat0, lng0, ...]` coordinates
   * with zero per-cell object allocations.
   */
  static cellsToLatLngs(cells, out) {
    return cellsToLatLngs(cells, out);
  }
  /**
   * Returns the center geographic coordinates (lat, lng) of a triangular cell
   */
  static cellToLatLng(id) {
    return cellToLatLng(id);
  }
  /**
   * Returns the 3 spherical boundary vertices of the triangular cell
   */
  static cellToBoundary(id) {
    return cellToBoundary(id);
  }
  /**
   * Returns the parent cell at a coarser resolution using exact bit-shift
   */
  static cellToParent(id, targetResolution) {
    return cellToParent(id, targetResolution);
  }
  /**
   * Returns all immediate child cells at targetResolution
   */
  static cellToChildren(id, targetResolution) {
    return cellToChildren(id, targetResolution);
  }
  /**
   * Returns the exact 1D contiguous range [startId, endId] of all descendant cells
   * at a finer targetResolution for instant B-Tree SQL index scans.
   */
  static cellToChildrenRange(id, targetResolution) {
    return cellToChildrenRange(id, targetResolution);
  }
  /**
   * Returns the three cells sharing a complete edge with this triangular cell.
   * Guarantees 100% reciprocal symmetry and edge sharing across icosahedron seams.
   */
  static getCellNeighbors(id) {
    return getCellNeighbors(id);
  }
  /**
   * Returns the triangular edge-adjacency graph disk within radius k.
   */
  static cellDisk(originId, radius) {
    return cellDisk(originId, radius);
  }
  /**
   * Canonical alias for cellDisk: returns the triangular edge-adjacency graph disk within radius k.
   */
  static getCellDisk(originId, radius) {
    return getCellDisk(originId, radius);
  }
  /**
   * Canonical alias for cellToBoundary: returns the 3 spherical boundary vertices of the triangular cell.
   */
  static getCellBoundary(id) {
    return getCellBoundary(id);
  }
  /**
   * Returns the center coordinate of a dual Voronoi cell (accepts either primal or dual ID)
   * without computing circumcenters or neighbors.
   */
  static dualCellToLatLng(id) {
    return dualCellToLatLng(id);
  }
  /**
   * Constructs the genuine spherical Voronoi dual cell (HexDual) for this cell.
   * Returns 6 spherical circumcenter vertices for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  static getHexDual(id) {
    return getHexDual(id);
  }
  /**
   * Returns the exact neighbor cells in the spherical Voronoi dual graph.
   * Returns 6 neighbors for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  static getHexNeighbors(id) {
    return getHexNeighbors(id);
  }
  /**
   * Canonical alias for getHexNeighbors: returns exact neighbors in the spherical Voronoi dual lattice.
   * Degree 6 for regular hexagons, degree 5 for the 12 pentagonal Euler singularities.
   */
  static getDualNeighbors(id) {
    return getDualNeighbors(id);
  }
  /**
   * Returns the exact spherical Voronoi boundary coordinates of the dual cell
   * (6 vertices for regular hexagons, 5 vertices for pentagons).
   */
  static getHexDualBoundary(id) {
    return getHexDualBoundary(id);
  }
  /**
   * Canonical alias for getHexDualBoundary: returns the perimeter coordinates of the spherical Voronoi dual cell.
   * (6 vertices for regular hexagons, 5 vertices for pentagons).
   */
  static getDualBoundary(id) {
    return getDualBoundary(id);
  }
  /**
   * Expands a breadth-first search on the hexagonal Voronoi dual graph up to radius k.
   * Produces 7 cells at radius 1, and 19 cells at radius 2 for regular hexagonal regions.
   */
  static hexRing(originId, radius) {
    return hexRing(originId, radius);
  }
  /**
   * Canonical alias for hexRing: expands a BFS disk on the spherical Voronoi dual graph up to radius k.
   */
  static getDualDisk(originId, radius) {
    return getDualDisk(originId, radius);
  }
  /**
   * Returns all canonical spherical Voronoi dual cells at the given resolution.
   * Total count is exactly 10 * 4^R + 2 (Euler characteristic).
   */
  static getResolutionDualCells(resolution) {
    return getResolutionDualCells(resolution);
  }
  /**
   * Singleton road network topology partition registry
   */
  static topology = defaultTopologyRegistry;
  /**
   * Compute topology-aware effective distance between two cells
   */
  static effectiveDistance(idA, idB, params, costMatrix, registry = defaultTopologyRegistry) {
    return effectiveDistance(idA, idB, params, costMatrix, registry);
  }
  /**
   * Calculate great-circle geodesic distance between two points in meters
   */
  static geodesicDistance(coordA, coordB) {
    return geodesicDistance(coordA, coordB);
  }
  /**
   * Extract the 12-bit topology cluster ID from the registry
   */
  static getTopologyCluster(id, registry = defaultTopologyRegistry) {
    return getTopologyCluster(id, registry);
  }
  /**
   * Sets a 12-bit topology cluster ID for a cell in the registry
   */
  static setTopologyCluster(id, clusterId, registry = defaultTopologyRegistry) {
    setTopologyCluster(id, clusterId, registry);
  }
  /**
   * Registers a topology cluster ID for the cell and returns the immutable TriHexId
   */
  static withTopologyCluster(id, clusterId, registry = defaultTopologyRegistry) {
    return withTopologyCluster(id, clusterId, registry);
  }
  /**
   * Check if two cells share the same road network partition cluster
   */
  static isSameCluster(idA, idB, registry = defaultTopologyRegistry) {
    return isSameCluster(idA, idB, registry);
  }
  /**
   * Converts a 64-bit TriHexId to a canonical 16-character lowercase hexadecimal string
   */
  static cellToString(id) {
    return cellToString(id);
  }
  /**
   * Parses a hexadecimal string into a 64-bit TriHexId with strict format validation
   */
  static stringToCell(str) {
    return stringToCell(str);
  }
  /**
   * Validates whether an input is a structurally sound 64-bit TriHexId
   */
  static isValidCell(input) {
    return isValidCell(input);
  }
  /**
   * JSON replacer function to safely serialize BigInt TriHexId values as hex strings
   */
  static bigIntReplacer(key, value) {
    return bigIntReplacer(key, value);
  }
  /**
   * Exports a triangular cell as an RFC 7946 GeoJSON Feature<Polygon>
   */
  static cellToGeoJSON(id) {
    return cellToGeoJSON(id);
  }
  /**
   * Exports the hexagonal Voronoi dual of a cell as an RFC 7946 GeoJSON Feature<Polygon>
   */
  static hexDualToGeoJSON(id) {
    return hexDualToGeoJSON(id);
  }
  /**
   * Bundles multiple TriHex cells into a standard GeoJSON FeatureCollection
   */
  static cellsToGeoJSON(ids, mode = "triangle") {
    return cellsToGeoJSON(ids, mode);
  }
  /**
   * Rasterizes a polyline route into an ordered sequence of contiguous TriHex cells
   * using spherical great-circle interpolation (Slerp).
   */
  static lineStringToCells(coordinates, resolution, topoCluster = 0) {
    return lineStringToCells(coordinates, resolution, topoCluster);
  }
  /**
   * Fills an arbitrary geographic polygon (with optional holes) with enclosing TriHex cells.
   */
  static polygonToCells(coordinates, resolution, options) {
    return polygonToCells(coordinates, resolution, options);
  }
  /**
   * Accelerated hierarchical quadtree polyfill for arbitrary polygons
   */
  static polygonToCellsHierarchical(coordinates, resolution, options) {
    return polygonToCellsHierarchical(coordinates, resolution, options);
  }
  /**
   * Directly rasterizes an arbitrary polygon into a maximally compacted set of mixed-resolution cells
   */
  static polygonToCompactedCells(coordinates, resolution, options) {
    return polygonToCompactedCells(coordinates, resolution, options);
  }
  /**
   * Constructs a canonical 63-bit Directed Edge ID representing flow from origin to adjacent destination
   */
  static getDirectedEdge(origin, destination) {
    return getDirectedEdge(origin, destination);
  }
  /**
   * Returns the origin cell ID of a directed edge
   */
  static getDirectedEdgeOrigin(edgeId) {
    return getDirectedEdgeOrigin(edgeId);
  }
  /**
   * Returns the destination cell ID of a directed edge
   */
  static getDirectedEdgeDestination(edgeId) {
    return getDirectedEdgeDestination(edgeId);
  }
  /**
   * Returns the shared boundary segment between the origin and destination of a directed edge
   */
  static getDirectedEdgeBoundary(edgeId) {
    return getDirectedEdgeBoundary(edgeId);
  }
  /**
   * Returns true if the given value is a valid directed edge ID
   */
  static isDirectedEdge(id) {
    return isDirectedEdge(id);
  }
  /**
   * Returns the approximate circumradius in meters for cells at a given resolution
   */
  static getResolutionCellRadius(resolution) {
    return getResolutionCellRadius(resolution);
  }
  /**
   * Compacts a set of cells by hierarchically merging 4-sibling clusters with deterministic sorting.
   */
  static compactCells(cells) {
    return compactCells(cells);
  }
  /**
   * Expands compacted cells down to a uniform target resolution.
   */
  static uncompactCells(cells, targetResolution) {
    return uncompactCells(cells, targetResolution);
  }
  /**
   * Unpack a 64-bit TriHexId into its individual components
   */
  static unpack(id) {
    return unpackTriHexId(id);
  }
  /**
   * Pack component fields into a 64-bit TriHexId (strictly 63-bit non-negative)
   */
  static pack(face, resolution, morton, _dualSector = 0, topoCluster = 0) {
    const cellId = packTriHexId(face, resolution, morton);
    if (topoCluster !== 0) {
      defaultTopologyRegistry.setCluster(cellId, topoCluster);
    }
    return cellId;
  }
  /**
   * Returns true if the cell is a dual Voronoi cell (Mode bit 53 is 1).
   */
  static isDualCell(id) {
    return isDualCellId(id);
  }
  /**
   * Returns true if the cell is a primal triangular cell (Mode bit 53 is 0).
   */
  static isPrimalCell(id) {
    return isPrimalCellId(id);
  }
  /**
   * Returns true if the cell is one of the 12 pentagonal Euler singularities in the dual Voronoi mesh.
   */
  static isPentagon(id) {
    return isPentagon(id);
  }
  /**
   * Returns the 12 canonical dual pentagonal cells at the given resolution.
   */
  static getPentagonCells(resolution) {
    return getPentagonCells(resolution);
  }
  /**
   * Extracts the resolution level (0 to 15) from a TriHexId.
   */
  static getCellResolution(id) {
    return getCellResolution(id);
  }
  /**
   * Extracts the icosahedron face index (0 to 19) from a TriHexId.
   */
  static getCellFace(id) {
    return getCellFace(id);
  }
  /**
   * Directly projects geographic coordinates to the enclosing spherical Voronoi dual cell.
   */
  static latLngToDualCell(lat, lng, resolution) {
    return latLngToDualCell(lat, lng, resolution);
  }
  /**
   * Returns the 3 spherical Voronoi dual cells corresponding to the 3 vertices of a primal triangle.
   */
  static primalToDualCells(id) {
    return primalToDualCells(id);
  }
  /**
   * Returns all incident primal triangular cells meeting at the vertex of a dual Voronoi cell.
   * Returns 6 primal triangles for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  static dualToPrimalCells(id) {
    return dualToPrimalCells(id);
  }
  /**
   * Returns all outgoing canonical 63-bit directed edge IDs originating from a given cell.
   */
  static originToDirectedEdges(origin) {
    return originToDirectedEdges(origin);
  }
  /**
   * Returns the spherical great-circle length (in meters) of a directed edge boundary.
   */
  static getDirectedEdgeLength(edgeId) {
    return getDirectedEdgeLength(edgeId);
  }
  /**
   * Returns concentric ring shells of spherical Voronoi dual cells partitioned by graph distance.
   */
  static hexRingDistances(originId, radius) {
    return hexRingDistances(originId, radius);
  }
  /**
   * Returns concentric ring shells of primal triangular cells partitioned by graph distance.
   */
  static cellDiskDistances(originId, radius) {
    return cellDiskDistances(originId, radius);
  }
  /**
   * Computes the discrete topological grid distance (number of cell hops) between two cells.
   */
  static gridDistance(origin, destination, options) {
    return gridDistance(origin, destination, options);
  }
  /**
   * Computes the discrete shortest grid path of contiguous cells between origin and destination.
   */
  static gridPath(origin, destination, options) {
    return gridPath(origin, destination, options);
  }
  /**
   * Computes the exact solid angle (in steradians) of a spherical triangle using Van Oosterom & Strackee formula.
   */
  static sphericalExcess(v1, v2, v3) {
    return sphericalExcess(v1, v2, v3);
  }
  /**
   * Computes the exact spherical surface area of any spherical polygon boundary.
   */
  static sphericalPolygonArea(coordinates, unit) {
    return sphericalPolygonArea(coordinates, unit);
  }
  /**
   * Computes the exact spherical surface area of any TriHex cell (primal triangle or dual Voronoi cell).
   */
  static cellArea(id, unit) {
    return cellArea(id, unit);
  }
  /**
   * Computes the exact spherical perimeter (total boundary edge length) of a TriHex cell.
   */
  static cellPerimeter(id, unit) {
    return cellPerimeter(id, unit);
  }
  /**
   * Returns the theoretical average surface area of cells at a given resolution.
   */
  static getResolutionAvgArea(resolution, mode, unit) {
    return getResolutionAvgArea(resolution, mode, unit);
  }
  /**
   * Returns the theoretical average edge length of primal triangular cells at a given resolution.
   */
  static getResolutionAvgEdgeLength(resolution, unit) {
    return getResolutionAvgEdgeLength(resolution, unit);
  }
  /**
   * Dissolves a collection of TriHex cells into a standard RFC 7946 GeoJSON MultiPolygon geometry.
   */
  static cellsToMultiPolygon(cells, mode) {
    return cellsToMultiPolygon(cells, mode);
  }
  /**
   * Dissolves a collection of TriHex cells into an RFC 7946 GeoJSON Feature<MultiPolygon>.
   */
  static cellsToMultiPolygonFeature(cells, properties, mode) {
    return cellsToMultiPolygonFeature(cells, properties, mode);
  }
  /**
   * Computes the exact RFC 7946 bounding box `[minLng, minLat, maxLng, maxLat]` of a single cell.
   */
  static cellToBBox(id, mode) {
    return cellToBBox(id, mode);
  }
  /**
   * Computes the minimum RFC 7946 bounding box enclosing a set of TriHex cells.
   */
  static cellsToBBox(cells, mode) {
    return cellsToBBox(cells, mode);
  }
  /**
   * Computes the area-weighted (or custom-weighted) spherical centroid of a set of TriHex cells.
   */
  static cellsToCentroid(cells, options) {
    return cellsToCentroid(cells, options);
  }
  /**
   * Returns all primal TriHex cells covering an RFC 7946 bounding box at the given resolution.
   */
  static bboxToCells(bbox, resolution, options) {
    return bboxToCells(bbox, resolution, options);
  }
  /**
   * Converts an array of TriHexIds into a validated `BigInt64Array` for zero-copy Arrow/Parquet use.
   */
  static cellsToBigInt64Array(cells) {
    return cellsToBigInt64Array(cells);
  }
  /**
   * Converts a `BigInt64Array` back into a validated array of TriHexIds.
   */
  static bigInt64ArrayToCells(arr) {
    return bigInt64ArrayToCells(arr);
  }
  /**
   * Partitions a set of TriHex cells into connected components over the discrete adjacency graph.
   */
  static connectedComponents(cells, options) {
    return connectedComponents(cells, options);
  }
  /**
   * Runs DBSCAN directly on the discrete TriHex adjacency graph using k-disk neighborhoods.
   */
  static latticeDBSCAN(points, options) {
    return latticeDBSCAN(points, options);
  }
  /**
   * Applies discrete kernel smoothing / KDE over the TriHex adjacency graph.
   */
  static smoothCellValues(values, options) {
    return smoothCellValues(values, options);
  }
  /**
   * Computes the spherical convex hull of a set of TriHex cells as a GeoJSON Polygon.
   */
  static cellsToConvexHull(cells, options) {
    return cellsToConvexHull(cells, options);
  }
  /**
   * Resamples a geographic raster onto TriHex cells at the target resolution.
   */
  static rasterToCells(raster, resolution, options) {
    return rasterToCells(raster, resolution, options);
  }
  /**
   * Computes summary zonal statistics over the union of the provided TriHex cells.
   */
  static zonalStats(cells, raster, options) {
    return zonalStats(cells, raster, options);
  }
  /**
   * Computes the Unix epoch bucket index for a timestamp and granularity.
   */
  static timeBucket(ts, granularity, epochOffsetMs) {
    return timeBucket(ts, granularity, epochOffsetMs);
  }
  /**
   * Converts a bucket index back to its inclusive start Unix timestamp in milliseconds.
   */
  static bucketStartMs(bucket, granularity, epochOffsetMs) {
    return bucketStartMs(bucket, granularity, epochOffsetMs);
  }
  /**
   * Returns true if `id` is a tagged 63-bit `packed64` SpaceTimeKey (bit 62 = 1, bit 63 = 0).
   */
  static isPackedSpaceTimeKey(id) {
    return isPackedSpaceTimeKey(id);
  }
  static toSpaceTimeKey(cell, ts, granularity, scheme = "composite", options) {
    if (scheme === "composite") {
      return toSpaceTimeKey(cell, ts, granularity, "composite", options);
    }
    return toSpaceTimeKey(cell, ts, granularity, scheme, options);
  }
  /**
   * Decodes a space-time key back into its validated `{ cell, bucket }` components.
   */
  static fromSpaceTimeKey(key, scheme) {
    return fromSpaceTimeKey(key, scheme);
  }
  /**
   * Serializes a 128-bit `int128` SpaceTimeKey to a canonical 32-character lowercase hex string.
   */
  static spaceTimeKeyToHex(key128) {
    return spaceTimeKeyToHex(key128);
  }
  /**
   * Parses a 32-character hex string into a validated 128-bit `int128` SpaceTimeKey.
   */
  static hexToSpaceTimeKey(hexStr) {
    return hexToSpaceTimeKey(hexStr);
  }
  static spaceTimeRange(cell, targetResolution, tStart, tEnd, granularity, scheme, options) {
    if (scheme === "composite") {
      return spaceTimeRange(
        cell,
        targetResolution,
        tStart,
        tEnd,
        granularity,
        "composite",
        options
      );
    }
    return spaceTimeRange(cell, targetResolution, tStart, tEnd, granularity, scheme, options);
  }
  /**
   * Formats a Redis Cluster hash-tagged space-time key aligned with `src/dispatch.ts`.
   */
  static formatSpaceTimeRedisKey(cityId, cellId, bucket, shardResolution) {
    return formatSpaceTimeRedisKey(cityId, cellId, bucket, shardResolution);
  }
  /**
   * Encodes a timestamped GPS trajectory into a compact lossless binary buffer.
   */
  static encodeTrajectory(points, resolution, options) {
    return encodeTrajectory(points, resolution, options);
  }
  /**
   * Compresses pre-aggregated `TrajectoryRun[]` into a compact binary buffer.
   */
  static compressRuns(runs) {
    return compressRuns(runs);
  }
  /**
   * Decodes a binary trajectory buffer back into its exact `TrajectoryRun[]` sequence.
   */
  static decodeTrajectory(bytes) {
    return decodeTrajectory(bytes);
  }
  /**
   * Converts parallel `GeoCoord[]` and timestamp arrays into `TrajectoryPoint[]`.
   */
  static routeToGeoPoints(route, timestampsMs) {
    return routeToGeoPoints(route, timestampsMs);
  }
  /**
   * Builds a 4D spatio-temporal safety / ETA corridor around a planned route.
   */
  static routeCorridor(route, resolution, options) {
    return routeCorridor(route, resolution, options);
  }
  /**
   * Checks live `(cell, t)` status (`ON_ROUTE`, `OFF_ROUTE`, `EARLY`, `LATE`) against a corridor.
   */
  static checkCorridorStatus(corridor, cell, t) {
    return checkCorridorStatus(corridor, cell, t);
  }
  /**
   * Returns `true` if `(cell, t)` falls within both spatial and temporal bounds of a corridor.
   */
  static isInCorridor(corridor, cell, t) {
    return isInCorridor(corridor, cell, t);
  }
  /**
   * Returns `true` if `a` and `b` represent the exact same cell.
   */
  static cellEquals(a, b) {
    return cellEquals(a, b);
  }
  /**
   * Returns `true` if cell `a` completely contains cell `b` (exact and integer-only for primal cells).
   */
  static cellContains(a, b) {
    return cellContains(a, b);
  }
  /**
   * Returns `true` if cell `a` lies completely within cell `b`.
   */
  static cellWithin(a, b) {
    return cellWithin(a, b);
  }
  /**
   * Returns `true` if cells `a` and `b` share interior area.
   */
  static cellIntersects(a, b) {
    return cellIntersects(a, b);
  }
  /**
   * Returns `true` if cells `a` and `b` share boundary edge(s) or vertex(es) without interior overlap.
   */
  static cellTouches(a, b) {
    return cellTouches(a, b);
  }
  /**
   * Returns `true` if cells `a` and `b` neither intersect nor touch.
   */
  static cellDisjoint(a, b) {
    return cellDisjoint(a, b);
  }
  /**
   * Returns `true` if any cell in `setA` intersects any cell in `setB` (supports compacted primal sets).
   */
  static cellSetsIntersect(setA, setB) {
    return cellSetsIntersect(setA, setB);
  }
  /**
   * Returns `true` if `candidate` is covered by at least one cell in `set`.
   */
  static cellSetContainsCell(set, candidate) {
    return cellSetContainsCell(set, candidate);
  }
  /**
   * Returns `true` if every cell in `inner` is contained within some cell of `outer`.
   */
  static cellSetContains(outer, inner) {
    return cellSetContains(outer, inner);
  }
  /**
   * Formats a `TriHexId` as an OGC-style textual zone identifier (`T-...` or `H-...`).
   */
  static cellToZoneId(id) {
    return cellToZoneId(id);
  }
  /**
   * Parses a textual TriHex zone identifier back into a validated `TriHexId`.
   */
  static zoneIdToCell(zoneId) {
    return zoneIdToCell(zoneId);
  }
  /**
   * Formats a `TriHexId` as a proposed OGC DGGRS URI (`urn:ogc:dggrs:trihex:{zoneId}`).
   */
  static cellToZoneURI(id) {
    return cellToZoneURI(id);
  }
  /**
   * Parses a proposed OGC DGGRS URI back into a validated `TriHexId`.
   */
  static zoneURIToCell(uri) {
    return zoneURIToCell(uri);
  }
  /** Proposed OGC DGGRS URI prefix for TriHex zone identifiers. */
  static ZONE_URI_PREFIX = TRIHEX_ZONE_URI_PREFIX;
  /**
   * Creates an instance of the Multi-Tier Mobility Dispatch Engine
   */
  static createDispatchEngine(options) {
    return new DispatchEngine(options);
  }
};
var latLngToCell = TriHex.latLngToCell;
var index_default = TriHex;
export {
  BIT_LAYOUT,
  DEFAULT_SHARD_RESOLUTION,
  DUAL_PREFIX,
  DispatchEngine,
  EARTH_RADIUS_METERS2 as EARTH_RADIUS_METERS,
  EDGE_BIT_LAYOUT,
  FACE_CENTROIDS,
  FACE_EDGE_NEIGHBORS,
  FACE_NORMALS,
  ICOSAHEDRON_FACES,
  ICOSAHEDRON_VERTICES,
  InMemoryDriverRegistry,
  InMemoryDriverSpatialStore,
  MAX_CELL_RING_RADIUS,
  MAX_HEX_RING_RADIUS,
  MIGRATE_DRIVER_LUA,
  PRIMAL_PREFIX,
  PROJ_SCRATCH,
  REMOVE_DRIVER_LUA,
  SPACETIME_BIT_LAYOUT,
  SimulatedRoadRoutingProvider,
  TRIHEX_ZONE_URI_PREFIX,
  TopologyPartitionRegistry,
  TopologyRoutingProvider,
  TriHex,
  VERTEX_FACES,
  VersionedRoadGraph,
  barycentricToMorton,
  barycentricToMortonInt,
  bboxToCells,
  bigInt64ArrayToCells,
  bigIntReplacer,
  bucketStartMs,
  cellArea,
  cellContains,
  cellDisjoint,
  cellDisk,
  cellDiskDistances,
  cellEquals,
  cellIntersects,
  cellPerimeter,
  cellSetContains,
  cellSetContainsCell,
  cellSetsIntersect,
  cellToBBox,
  cellToBoundary,
  cellToChildren,
  cellToChildrenRange,
  cellToGeoJSON,
  cellToLatLng,
  cellToParent,
  cellToString,
  cellToZoneId,
  cellToZoneURI,
  cellTouches,
  cellWithin,
  cellsToBBox,
  cellsToBigInt64Array,
  cellsToCentroid,
  cellsToConvexHull,
  cellsToGeoJSON,
  cellsToLatLngs,
  cellsToMultiPolygon,
  cellsToMultiPolygonFeature,
  checkCorridorStatus,
  compactCells,
  compressRuns,
  connectedComponents,
  createHighwayTopology,
  createRiverBarrierTopology,
  crossProduct,
  decodeTrajectory,
  index_default as default,
  defaultTopologyRegistry,
  dotProduct,
  dualCellToLatLng,
  dualToPrimalCells,
  effectiveDistance,
  encodeTrajectory,
  evaluateCandidateRecall,
  faceBarycentricToVector3D,
  faceBarycentricToXYZInto,
  formatCellKey,
  formatDriverKey,
  formatSpaceTimeRedisKey,
  fromSpaceTimeKey,
  geoToVector3D,
  geodesicDistance,
  getCanonicalVertex,
  getCellBoundary,
  getCellDisk,
  getCellFace,
  getCellNeighbors,
  getCellResolution,
  getDirectedEdge,
  getDirectedEdgeBoundary,
  getDirectedEdgeDestination,
  getDirectedEdgeDetails,
  getDirectedEdgeLength,
  getDirectedEdgeOrigin,
  getDualBoundary,
  getDualDisk,
  getDualNeighbors,
  getHexDual,
  getHexDualBoundary,
  getHexNeighbors,
  getPentagonCells,
  getResolutionAvgArea,
  getResolutionAvgEdgeLength,
  getResolutionCellRadius,
  getResolutionDualCells,
  getSpatialShard,
  getTopologyCluster,
  gridDistance,
  gridPath,
  gridToMortonInt,
  hexDualToGeoJSON,
  hexRing,
  hexRingDistances,
  hexToSpaceTimeKey,
  inverseProjectFromFace,
  inverseProjectFromFaceInto,
  isDirectedEdge,
  isDualCellId,
  isInCorridor,
  isPackedSpaceTimeKey,
  isPentagon,
  isPrimalCellId,
  isSameCluster,
  isValidCell,
  latLngToCell,
  latLngToDualCell,
  latLngsToCells,
  latticeDBSCAN,
  lineStringToCells,
  mortonNumToXYUpPacked,
  mortonToCorners,
  mortonToGridInt,
  normalize,
  originToDirectedEdges,
  packDualCellId,
  packTriHexId,
  polygonToCells,
  polygonToCellsHierarchical,
  polygonToCompactedCells,
  primalToDualCells,
  projectGeoToFaceScratch,
  projectToFace,
  rasterToCells,
  resolveCanonicalDualVertex,
  routeCorridor,
  routeToGeoPoints,
  setTopologyCluster,
  slerp,
  smoothCellValues,
  spaceTimeKeyToHex,
  spaceTimeRange,
  sphericalExcess,
  sphericalPolygonArea,
  stringToCell,
  timeBucket,
  toSpaceTimeKey,
  uncompactCells,
  unpackDualCellId,
  unpackTriHexId,
  validateCellId,
  validateCoordinates,
  validateDirectedEdge,
  validateHomogeneousType,
  validateRadius,
  validateResolution,
  validateSameResolution,
  vector3DToGeo,
  withTopologyCluster,
  zonalStats,
  zoneIdToCell,
  zoneURIToCell
};

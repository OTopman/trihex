"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cellsToMultiPolygon = cellsToMultiPolygon;
exports.cellsToMultiPolygonFeature = cellsToMultiPolygonFeature;
const compaction_1 = require("./compaction");
const hex_dual_1 = require("./hex-dual");
const icosahedron_1 = require("./icosahedron");
const triangle_quadtree_1 = require("./triangle-quadtree");
const validation_1 = require("./validation");
/**
 * Quantizes a geographic coordinate to 7 decimal places (~1.1 cm precision)
 * to ensure exact floating-point edge equality across cell boundaries.
 */
function quantizeCoord(c) {
    let lng = c.lng;
    while (lng < -180)
        lng += 360;
    while (lng >= 180)
        lng -= 360;
    return `${c.lat.toFixed(7)},${lng.toFixed(7)}`;
}
/**
 * Computes the signed solid angle (spherical excess) of a closed spherical ring.
 * Counter-clockwise exterior rings produce positive excess.
 * Clockwise interior hole rings produce negative excess.
 */
function getRingSignedExcess(ring) {
    const n = ring.length - 1;
    if (n < 3)
        return 0;
    const vectors = [];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
        const v = (0, icosahedron_1.geoToVector3D)(ring[i].lat, ring[i].lng);
        vectors.push(v);
        cx += v[0];
        cy += v[1];
        cz += v[2];
    }
    const norm = Math.hypot(cx, cy, cz);
    if (norm < 1e-12)
        return 0;
    const centroid = [cx / norm, cy / norm, cz / norm];
    let totalExcess = 0;
    for (let i = 0; i < n; i++) {
        const v1 = vectors[i];
        const v2 = vectors[(i + 1) % n];
        const cross = [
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
function isPointInSphericalRing(point, ring) {
    const P = (0, icosahedron_1.geoToVector3D)(point.lat, point.lng);
    let totalAngle = 0;
    const n = ring.length - 1;
    for (let i = 0; i < n; i++) {
        const A = (0, icosahedron_1.geoToVector3D)(ring[i].lat, ring[i].lng);
        const B = (0, icosahedron_1.geoToVector3D)(ring[i + 1].lat, ring[i + 1].lng);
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
function getHoleTestPoint(holeRing) {
    const A = (0, icosahedron_1.geoToVector3D)(holeRing[0].lat, holeRing[0].lng);
    const B = (0, icosahedron_1.geoToVector3D)(holeRing[1].lat, holeRing[1].lng);
    const M = (0, icosahedron_1.normalize)([A[0] + B[0], A[1] + B[1], A[2] + B[2]]);
    const T = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    // CW loop has interior to its right. Normal pointing right on tangent plane: T × M
    const inward = (0, icosahedron_1.normalize)((0, icosahedron_1.crossProduct)(T, M));
    const testPt3D = (0, icosahedron_1.normalize)([
        M[0] + 0.0001 * inward[0],
        M[1] + 0.0001 * inward[1],
        M[2] + 0.0001 * inward[2],
    ]);
    return (0, icosahedron_1.vector3DToGeo)(testPt3D);
}
/**
 * Computes turn angle on the sphere's tangent plane at vertex V between incoming vector (prev -> V)
 * and candidate outgoing vector (V -> cand).
 * Smaller (more negative) angle represents a sharper right turn.
 */
function getTurnAngle(prev, curr, cand) {
    const V = (0, icosahedron_1.geoToVector3D)(curr.lat, curr.lng);
    const P = (0, icosahedron_1.geoToVector3D)(prev.lat, prev.lng);
    const C = (0, icosahedron_1.geoToVector3D)(cand.lat, cand.lng);
    const tIn = [V[0] - P[0], V[1] - P[1], V[2] - P[2]];
    const tOut = [C[0] - V[0], C[1] - V[1], C[2] - V[2]];
    const u = (0, icosahedron_1.normalize)([
        tIn[0] - (0, icosahedron_1.dotProduct)(tIn, V) * V[0],
        tIn[1] - (0, icosahedron_1.dotProduct)(tIn, V) * V[1],
        tIn[2] - (0, icosahedron_1.dotProduct)(tIn, V) * V[2],
    ]);
    const w = (0, icosahedron_1.normalize)([
        tOut[0] - (0, icosahedron_1.dotProduct)(tOut, V) * V[0],
        tOut[1] - (0, icosahedron_1.dotProduct)(tOut, V) * V[1],
        tOut[2] - (0, icosahedron_1.dotProduct)(tOut, V) * V[2],
    ]);
    const uPerp = (0, icosahedron_1.crossProduct)(V, u);
    const x = (0, icosahedron_1.dotProduct)(w, u);
    const y = (0, icosahedron_1.dotProduct)(w, uPerp);
    return Math.atan2(y, x);
}
/**
 * Dissolves a collection of TriHex cells into a standard RFC 7946 GeoJSON MultiPolygon geometry.
 *
 * Capabilities:
 *  1. Boundary edge cancellation: shared internal edges between adjacent cells cancel out cleanly.
 *  2. Mixed-resolution normalization: uncompacts multi-resolution primal cells to uniform resolution.
 *  3. Topological classification: automatically classifies stitched rings into exterior shells vs holes.
 *  4. Disjoint clustering: separates disconnected cell islands into distinct Polygons.
 *  5. Dual Voronoi and Primal Triangle support: dissolves hexagonal clusters and triangular meshes.
 *
 * @param cells Array of TriHexId cell identifiers
 * @param mode Representation mode ('triangle' or 'hexDual'). Inferred if omitted.
 * @returns GeoJSON MultiPolygon geometry with [longitude, latitude] coordinates
 */
function cellsToMultiPolygon(cells, mode) {
    if (!Array.isArray(cells) || cells.length === 0) {
        return {
            type: 'MultiPolygon',
            coordinates: [],
        };
    }
    // 1. Validate all cell IDs and deduplicate
    for (const c of cells) {
        (0, validation_1.validateCellId)(c);
    }
    const uniqueCells = Array.from(new Set(cells));
    (0, validation_1.validateHomogeneousType)(uniqueCells);
    // 2. Resolve representation mode
    const effectiveMode = mode ?? ((0, hex_dual_1.isDualCellId)(uniqueCells[0]) ? 'hexDual' : 'triangle');
    if (effectiveMode === 'hexDual') {
        for (const c of uniqueCells) {
            if (!(0, hex_dual_1.isDualCellId)(c)) {
                throw new TypeError(`Expected dual Voronoi cell ID in 'hexDual' mode, received primal ID 0x${c.toString(16)}`);
            }
        }
        // Dual Voronoi cells must be of uniform resolution
        (0, validation_1.validateSameResolution)(uniqueCells);
    }
    else {
        for (const c of uniqueCells) {
            if (!(0, hex_dual_1.isPrimalCellId)(c)) {
                throw new TypeError(`Expected primal triangle cell ID in 'triangle' mode, received dual ID 0x${c.toString(16)}`);
            }
        }
    }
    // 3. Mixed-resolution normalization for primal triangles
    let normalizedCells = uniqueCells;
    if (effectiveMode === 'triangle') {
        let maxRes = 0;
        for (const c of uniqueCells) {
            const { resolution } = (0, triangle_quadtree_1.unpackTriHexId)(c);
            if (resolution > maxRes)
                maxRes = resolution;
        }
        const hasMixedRes = uniqueCells.some((c) => (0, triangle_quadtree_1.unpackTriHexId)(c).resolution < maxRes);
        if (hasMixedRes) {
            normalizedCells = (0, compaction_1.uncompactCells)(uniqueCells, maxRes);
        }
    }
    // 4. Extract boundary segments and cancel shared internal edges
    const edges = new Map();
    for (const cellId of normalizedCells) {
        const boundary = effectiveMode === 'hexDual' ? (0, hex_dual_1.getHexDualBoundary)(cellId) : (0, triangle_quadtree_1.cellToBoundary)(cellId);
        const k = boundary.length;
        for (let i = 0; i < k; i++) {
            const p1 = boundary[i];
            const p2 = boundary[(i + 1) % k];
            const k1 = quantizeCoord(p1);
            const k2 = quantizeCoord(p2);
            if (k1 === k2)
                continue;
            const edgeKey = `${k1}->${k2}`;
            const revKey = `${k2}->${k1}`;
            if (edges.has(revKey)) {
                // Shared internal boundary: cancels out
                edges.delete(revKey);
            }
            else {
                edges.set(edgeKey, { from: p1, to: p2, k1, k2 });
            }
        }
    }
    if (edges.size === 0) {
        return {
            type: 'MultiPolygon',
            coordinates: [],
        };
    }
    // 5. Build directed adjacency map for loop stitching
    const adjacency = new Map();
    for (const [, edge] of edges) {
        if (!adjacency.has(edge.k1)) {
            adjacency.set(edge.k1, []);
        }
        adjacency.get(edge.k1).push(edge);
    }
    // 6. Stitch loops
    const rawRings = [];
    while (edges.size > 0) {
        const startEdge = edges.values().next().value;
        edges.delete(`${startEdge.k1}->${startEdge.k2}`);
        const ring = [startEdge.from];
        let curr = startEdge;
        while (true) {
            ring.push(curr.to);
            const candidates = adjacency.get(curr.k2) || [];
            // Filter to unvisited candidate edges
            const available = candidates.filter((cand) => edges.has(`${cand.k1}->${cand.k2}`));
            if (available.length === 0) {
                break;
            }
            let nextEdge;
            if (available.length === 1) {
                nextEdge = available[0];
            }
            else {
                // Pinch point: take sharpest right turn (smallest turn angle) to keep interior to left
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
            // Check if ring loop is closed
            if (curr.k2 === quantizeCoord(ring[0])) {
                ring.push(curr.to);
                break;
            }
        }
        if (ring.length >= 4) {
            rawRings.push(ring);
        }
    }
    // 7. Classify stitched rings into exterior shells vs holes
    const exteriorRings = [];
    const holeRings = [];
    for (const ring of rawRings) {
        const signedExcess = getRingSignedExcess(ring);
        if (signedExcess > 0) {
            exteriorRings.push({ ring, area: signedExcess });
        }
        else if (signedExcess < 0) {
            holeRings.push(ring);
        }
    }
    // If no exterior rings classified (e.g. inverted winding), treat largest ring as exterior
    if (exteriorRings.length === 0 && holeRings.length > 0) {
        const sorted = [...holeRings].sort((a, b) => Math.abs(getRingSignedExcess(b)) - Math.abs(getRingSignedExcess(a)));
        exteriorRings.push({
            ring: sorted[0].slice().reverse(),
            area: Math.abs(getRingSignedExcess(sorted[0])),
        });
        holeRings.splice(holeRings.indexOf(sorted[0]), 1);
    }
    const polygons = exteriorRings.map(({ ring, area }) => ({
        exterior: ring.map((c) => [c.lng, c.lat]),
        holes: [],
        rawRing: ring,
        area,
    }));
    for (const hole of holeRings) {
        const testPoint = getHoleTestPoint(hole);
        const holeCoords = hole.map((c) => [c.lng, c.lat]);
        // Find all containing exterior rings
        const containing = polygons.filter((p) => isPointInSphericalRing(testPoint, p.rawRing));
        if (containing.length === 1) {
            containing[0].holes.push(holeCoords);
        }
        else if (containing.length > 1) {
            // Pick the innermost enclosing polygon (smallest area)
            containing.sort((a, b) => a.area - b.area);
            containing[0].holes.push(holeCoords);
        }
        else if (polygons.length > 0) {
            // Fallback: assign to the first polygon
            polygons[0].holes.push(holeCoords);
        }
    }
    const coordinates = polygons.map((p) => [p.exterior, ...p.holes]);
    return {
        type: 'MultiPolygon',
        coordinates,
    };
}
/**
 * Dissolves a collection of TriHex cells into an RFC 7946 GeoJSON Feature<MultiPolygon>.
 *
 * @param cells Array of TriHexId cell identifiers
 * @param properties Optional properties object attached to the Feature
 * @param mode Representation mode ('triangle' or 'hexDual')
 */
function cellsToMultiPolygonFeature(cells, properties = {}, mode) {
    const geometry = cellsToMultiPolygon(cells, mode);
    return {
        type: 'Feature',
        geometry,
        properties: {
            cellCount: cells.length,
            ...properties,
        },
    };
}

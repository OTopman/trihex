"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EARTH_RADIUS_METERS = void 0;
exports.sphericalExcess = sphericalExcess;
exports.sphericalPolygonArea = sphericalPolygonArea;
exports.cellArea = cellArea;
exports.cellPerimeter = cellPerimeter;
exports.getResolutionAvgArea = getResolutionAvgArea;
exports.getResolutionAvgEdgeLength = getResolutionAvgEdgeLength;
const hex_dual_1 = require("./hex-dual");
const icosahedron_1 = require("./icosahedron");
const triangle_quadtree_1 = require("./triangle-quadtree");
const validation_1 = require("./validation");
exports.EARTH_RADIUS_METERS = 6371008.8;
const TOTAL_SPHERE_STERADIANS = 4 * Math.PI;
const ICOSAHEDRON_EDGE_ANGLE_RAD = Math.acos(1 / Math.sqrt(5));
/**
 * Computes the exact solid angle (spherical excess in steradians) of a spherical triangle
 * defined by three 3D unit vectors using the numerically stable Van Oosterom and Strackee (1983) formula.
 *
 * @param v1 First vertex on unit sphere
 * @param v2 Second vertex on unit sphere
 * @param v3 Third vertex on unit sphere
 * @returns Solid angle in steradians [0, 2π]
 */
function sphericalExcess(v1, v2, v3) {
    const u1 = (0, icosahedron_1.normalize)(v1);
    const u2 = (0, icosahedron_1.normalize)(v2);
    const u3 = (0, icosahedron_1.normalize)(v3);
    // Scalar triple product: u1 · (u2 × u3)
    const cross = [
        u2[1] * u3[2] - u2[2] * u3[1],
        u2[2] * u3[0] - u2[0] * u3[2],
        u2[0] * u3[1] - u2[1] * u3[0],
    ];
    const num = u1[0] * cross[0] + u1[1] * cross[1] + u1[2] * cross[2];
    const dot12 = u1[0] * u2[0] + u1[1] * u2[1] + u1[2] * u2[2];
    const dot23 = u2[0] * u3[0] + u2[1] * u3[1] + u2[2] * u3[2];
    const dot31 = u3[0] * u1[0] + u3[1] * u1[1] + u3[2] * u1[2];
    const den = 1 + dot12 + dot23 + dot31;
    return 2 * Math.abs(Math.atan2(num, den));
}
/**
 * Converts steradians (rads²) into the requested area unit.
 */
function convertAreaFromSteradians(steradians, unit = 'm2') {
    if (unit === 'rads2') {
        return steradians;
    }
    const m2 = steradians * exports.EARTH_RADIUS_METERS * exports.EARTH_RADIUS_METERS;
    if (unit === 'km2') {
        return m2 / 1e6;
    }
    return m2;
}
/**
 * Computes the exact spherical surface area of any spherical polygon given as an array of GeoCoords.
 * Automatically handles both closed (first == last) and unclosed coordinate rings.
 * Decomposes polygons from their spherical centroid into spherical triangles.
 *
 * @param coordinates Array of geographic coordinates representing polygon boundary
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 */
function sphericalPolygonArea(coordinates, unit = 'm2') {
    if (!Array.isArray(coordinates) || coordinates.length < 3) {
        return 0;
    }
    // Strip duplicate closing vertex if present
    let coords = coordinates;
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    if (coordinates.length > 3 &&
        Math.abs(first.lat - last.lat) < 1e-12 &&
        Math.abs(first.lng - last.lng) < 1e-12) {
        coords = coordinates.slice(0, -1);
    }
    const n = coords.length;
    if (n < 3) {
        return 0;
    }
    const vectors = coords.map((c) => (0, icosahedron_1.geoToVector3D)(c.lat, c.lng));
    if (n === 3) {
        const excess = sphericalExcess(vectors[0], vectors[1], vectors[2]);
        return convertAreaFromSteradians(excess, unit);
    }
    // Compute spherical centroid of polygon vertices
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
        cx += vectors[i][0];
        cy += vectors[i][1];
        cz += vectors[i][2];
    }
    const centroid = (0, icosahedron_1.normalize)([cx, cy, cz]);
    // Sum signed spherical excesses of spherical triangles from centroid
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
    const excess = Math.abs(totalExcess);
    return convertAreaFromSteradians(excess, unit);
}
/**
 * Computes the exact spherical surface area of any TriHex cell (primal triangle or dual Voronoi cell).
 *
 * @param id 64-bit TriHexId (primal or dual)
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 * @returns Exact area on the spherical Earth model
 */
function cellArea(id, unit = 'm2') {
    (0, validation_1.validateCellId)(id);
    const boundary = (0, hex_dual_1.isDualCellId)(id) ? (0, hex_dual_1.getHexDualBoundary)(id) : (0, triangle_quadtree_1.cellToBoundary)(id);
    return sphericalPolygonArea(boundary, unit);
}
/**
 * Computes the exact spherical perimeter (total boundary edge length) of a TriHex cell.
 *
 * @param id 64-bit TriHexId (primal or dual)
 * @param unit Unit of length ('m' or 'km'). Defaults to 'm'.
 * @returns Perimeter length on spherical Earth model
 */
function cellPerimeter(id, unit = 'm') {
    (0, validation_1.validateCellId)(id);
    const boundary = (0, hex_dual_1.isDualCellId)(id) ? (0, hex_dual_1.getHexDualBoundary)(id) : (0, triangle_quadtree_1.cellToBoundary)(id);
    const n = boundary.length;
    let totalMeters = 0;
    for (let i = 0; i < n; i++) {
        totalMeters += (0, icosahedron_1.geodesicDistance)(boundary[i], boundary[(i + 1) % n]);
    }
    return unit === 'km' ? totalMeters / 1000 : totalMeters;
}
/**
 * Returns the theoretical average surface area of cells at a given resolution.
 *
 * @param resolution Hierarchy level (0..15)
 * @param mode 'triangle' for primal cells, 'hexDual' for dual Voronoi cells
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 */
function getResolutionAvgArea(resolution, mode = 'triangle', unit = 'm2') {
    (0, validation_1.validateResolution)(resolution);
    const cellCount = mode === 'hexDual' ? 10 * Math.pow(4, resolution) + 2 : 20 * Math.pow(4, resolution);
    const steradians = TOTAL_SPHERE_STERADIANS / cellCount;
    return convertAreaFromSteradians(steradians, unit);
}
/**
 * Returns the theoretical average edge length of primal triangular cells at a given resolution.
 *
 * @param resolution Hierarchy level (0..15)
 * @param unit Unit of length ('m' or 'km'). Defaults to 'm'.
 */
function getResolutionAvgEdgeLength(resolution, unit = 'm') {
    (0, validation_1.validateResolution)(resolution);
    const edgeAngleRad = ICOSAHEDRON_EDGE_ANGLE_RAD / Math.pow(2, resolution);
    const lengthMeters = edgeAngleRad * exports.EARTH_RADIUS_METERS;
    return unit === 'km' ? lengthMeters / 1000 : lengthMeters;
}

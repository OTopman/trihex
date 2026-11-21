import { AreaUnit, GeoCoord, LengthUnit, TriHexId, Vector3D } from './types';
export declare const EARTH_RADIUS_METERS = 6371008.8;
/**
 * Computes the exact solid angle (spherical excess in steradians) of a spherical triangle
 * defined by three 3D unit vectors using the numerically stable Van Oosterom and Strackee (1983) formula.
 *
 * @param v1 First vertex on unit sphere
 * @param v2 Second vertex on unit sphere
 * @param v3 Third vertex on unit sphere
 * @returns Solid angle in steradians [0, 2π]
 */
export declare function sphericalExcess(v1: Vector3D, v2: Vector3D, v3: Vector3D): number;
/**
 * Computes the exact spherical surface area of any spherical polygon given as an array of GeoCoords.
 * Automatically handles both closed (first == last) and unclosed coordinate rings.
 * Decomposes polygons from their spherical centroid into spherical triangles.
 *
 * @param coordinates Array of geographic coordinates representing polygon boundary
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 */
export declare function sphericalPolygonArea(coordinates: GeoCoord[], unit?: AreaUnit): number;
/**
 * Computes the exact spherical surface area of any TriHex cell (primal triangle or dual Voronoi cell).
 *
 * @param id 64-bit TriHexId (primal or dual)
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 * @returns Exact area on the spherical Earth model
 */
export declare function cellArea(id: TriHexId, unit?: AreaUnit): number;
/**
 * Computes the exact spherical perimeter (total boundary edge length) of a TriHex cell.
 *
 * @param id 64-bit TriHexId (primal or dual)
 * @param unit Unit of length ('m' or 'km'). Defaults to 'm'.
 * @returns Perimeter length on spherical Earth model
 */
export declare function cellPerimeter(id: TriHexId, unit?: LengthUnit): number;
/**
 * Returns the theoretical average surface area of cells at a given resolution.
 *
 * @param resolution Hierarchy level (0..15)
 * @param mode 'triangle' for primal cells, 'hexDual' for dual Voronoi cells
 * @param unit Unit of area ('m2', 'km2', or 'rads2'). Defaults to 'm2'.
 */
export declare function getResolutionAvgArea(resolution: number, mode?: 'triangle' | 'hexDual', unit?: AreaUnit): number;
/**
 * Returns the theoretical average edge length of primal triangular cells at a given resolution.
 *
 * @param resolution Hierarchy level (0..15)
 * @param unit Unit of length ('m' or 'km'). Defaults to 'm'.
 */
export declare function getResolutionAvgEdgeLength(resolution: number, unit?: LengthUnit): number;

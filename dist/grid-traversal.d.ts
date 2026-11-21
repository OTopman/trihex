import { GridDistanceOptions, TriHexId } from './types';
/**
 * Returns concentric ring shells of primal triangular cells partitioned by graph distance.
 * Output is an array where result[k] contains the cells at exact graph distance k from origin.
 */
export declare function cellDiskDistances(originId: TriHexId, radius: number): TriHexId[][];
/**
 * Returns concentric ring shells of spherical Voronoi dual cells partitioned by graph distance.
 * Output is an array where result[k] contains the dual cells at exact graph distance k from origin.
 * For regular hexagonal regions: result[0].length = 1, result[1].length = 6, result[2].length = 12.
 */
export declare function hexRingDistances(originId: TriHexId, radius: number): TriHexId[][];
/**
 * Computes the discrete topological grid distance (number of cell hops) between two cells.
 * Operates on both primal triangular meshes (3 neighbors/hop) and dual Voronoi meshes (5-6 neighbors/hop).
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the grid distance exceeds maxHops.
 */
export declare function gridDistance(origin: TriHexId, destination: TriHexId, options?: GridDistanceOptions): number;
/**
 * Computes the discrete shortest grid path of contiguous cells between origin and destination.
 * Operates on both primal triangular meshes and dual Voronoi meshes.
 * Returns an ordered array of cells starting with origin and ending with destination.
 *
 * @throws {TypeError} If one cell is primal and the other is dual.
 * @throws {RangeError} If the two cells have different resolutions.
 * @throws {RangeError} If the path length exceeds maxHops.
 */
export declare function gridPath(origin: TriHexId, destination: TriHexId, options?: GridDistanceOptions): TriHexId[];

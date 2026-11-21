import { GeoJSONFeature } from './geojson';
import { GeoJSONMultiPolygonGeometry, TriHexId } from './types';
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
export declare function cellsToMultiPolygon(cells: TriHexId[], mode?: 'triangle' | 'hexDual'): GeoJSONMultiPolygonGeometry;
/**
 * Dissolves a collection of TriHex cells into an RFC 7946 GeoJSON Feature<MultiPolygon>.
 *
 * @param cells Array of TriHexId cell identifiers
 * @param properties Optional properties object attached to the Feature
 * @param mode Representation mode ('triangle' or 'hexDual')
 */
export declare function cellsToMultiPolygonFeature(cells: TriHexId[], properties?: Record<string, unknown>, mode?: 'triangle' | 'hexDual'): GeoJSONFeature<GeoJSONMultiPolygonGeometry>;

import { cellDisk, getCellDisk, getCellNeighbors } from './adjacency';
import {
  cellsToConvexHull,
  CellsToConvexHullOptions,
  connectedComponents,
  ConnectedComponentsOptions,
  latticeDBSCAN,
  LatticeDBSCANOptions,
  LatticeDBSCANResult,
  LatticePoint,
  RasterSource,
  rasterToCells,
  RasterToCellsOptions,
  smoothCellValues,
  SmoothCellValuesOptions,
  zonalStats,
  ZonalStatsOptions,
  ZonalStatsResult,
} from './analytics';
import {
  bboxToCells,
  bigInt64ArrayToCells,
  cellsToBBox,
  cellsToBigInt64Array,
  cellsToCentroid,
  cellsToLatLngs,
  cellToBBox,
  latLngsToCells,
} from './bounds';
import { compactCells, uncompactCells } from './compaction';
import {
  checkCorridorStatus,
  CorridorStatus,
  isInCorridor,
  routeCorridor,
  RouteCorridor,
  RouteCorridorOptions,
} from './corridor';
import {
  getDirectedEdge,
  getDirectedEdgeBoundary,
  getDirectedEdgeDestination,
  getDirectedEdgeLength,
  getDirectedEdgeOrigin,
  isDirectedEdge,
  originToDirectedEdges,
} from './directed-edge';
import { DispatchEngine, DispatchEngineOptions } from './dispatch';
import {
  CellFeatureProperties,
  cellsToGeoJSON,
  cellToGeoJSON,
  GeoJSONFeature,
  GeoJSONFeatureCollection,
  GeoJSONPolygonGeometry,
  hexDualToGeoJSON,
} from './geojson';
import { cellDiskDistances, gridDistance, gridPath, hexRingDistances } from './grid-traversal';
import {
  dualCellToLatLng,
  dualToPrimalCells,
  getCellFace,
  getCellResolution,
  getDualBoundary,
  getDualDisk,
  getDualNeighbors,
  getHexDual,
  getHexDualBoundary,
  getHexNeighbors,
  getPentagonCells,
  getResolutionDualCells,
  hexRing,
  isDualCellId,
  isPentagon,
  isPrimalCellId,
  latLngToDualCell,
  primalToDualCells,
} from './hex-dual';
import { geodesicDistance, PROJ_SCRATCH, projectGeoToFaceScratch } from './icosahedron';
import {
  defaultTopologyRegistry,
  effectiveDistance,
  getTopologyCluster,
  isSameCluster,
  setTopologyCluster,
  TopologyPartitionRegistry,
  withTopologyCluster,
} from './network-metric';
import {
  cellContains,
  cellDisjoint,
  cellEquals,
  cellIntersects,
  cellSetContains,
  cellSetContainsCell,
  cellSetsIntersect,
  cellTouches,
  cellWithin,
} from './predicates';
import {
  getResolutionCellRadius,
  lineStringToCells,
  polygonToCells,
  polygonToCellsHierarchical,
  polygonToCompactedCells,
  RasterizePolygonOptions,
} from './rasterization';
import { bigIntReplacer, cellToString, isValidCell, stringToCell } from './serialization';
import {
  bucketStartMs,
  CompositeSpaceTimeKey,
  CompositeSpaceTimeRange,
  formatSpaceTimeRedisKey,
  fromSpaceTimeKey,
  hexToSpaceTimeKey,
  IntSpaceTimeRange,
  isPackedSpaceTimeKey,
  SpaceTimeKeyOptions,
  spaceTimeKeyToHex,
  spaceTimeRange,
  SpaceTimeScheme,
  timeBucket,
  TimeGranularity,
  toSpaceTimeKey,
} from './spacetime';
import {
  cellArea,
  cellPerimeter,
  getResolutionAvgArea,
  getResolutionAvgEdgeLength,
  sphericalExcess,
  sphericalPolygonArea,
} from './spatial-metrics';
import { cellsToMultiPolygon, cellsToMultiPolygonFeature } from './spatial-union';
import {
  compressRuns,
  decodeTrajectory,
  encodeTrajectory,
  EncodeTrajectoryOptions,
  routeToGeoPoints,
  TrajectoryPoint,
  TrajectoryRun,
} from './trajectory';
import {
  barycentricToMortonInt,
  cellToBoundary,
  cellToChildren,
  cellToChildrenRange,
  cellToLatLng,
  cellToParent,
  getCellBoundary,
  packTriHexId,
  unpackTriHexId,
} from './triangle-quadtree';
import {
  AreaUnit,
  BBox,
  CellRange,
  CellsToCentroidOptions,
  EffectiveDistanceParams,
  GeoCoord,
  GeoJSONMultiPolygonGeometry,
  GridDistanceOptions,
  HexDual,
  LengthUnit,
  TriHexEdgeId,
  TriHexId,
} from './types';
import { PRIMAL_PREFIX, validateCoordinates, validateResolution } from './validation';
import {
  cellToZoneId,
  cellToZoneURI,
  TRIHEX_ZONE_URI_PREFIX,
  zoneIdToCell,
  zoneURIToCell,
} from './zone-id';

/**
 * TriHex: Unified 64-bit Discrete Global Grid System & Mobility Spatial Engine
 *
 * Provides:
 *  1. Exact 1:4 hierarchical triangular quadtree on the spherical icosahedron.
 *  2. Genuine spherical Voronoi dual (hexagonal tiling with 12 pentagonal singularities).
 *  3. Exact 1D database B-Tree descendant range intervals (100% density, zero false positives).
 *  4. Storage & database independence: Zero runtime database dependencies.
 *  5. Clean separation of spatial indexing and mobility dispatch architecture.
 */
export class TriHex {
  /**
   * Convert geographic coordinates (latitude, longitude) to a 64-bit TriHexId
   * at the specified resolution (0 to 15).
   */
  public static latLngToCell(
    lat: number,
    lng: number,
    resolution: number,
    topoCluster = 0
  ): TriHexId {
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
  public static latLngsToCells(
    coords: Float64Array,
    resolution: number,
    out?: BigInt64Array
  ): BigInt64Array {
    return latLngsToCells(coords, resolution, out);
  }

  /**
   * Batch-decodes primal or dual TriHexIds into interleaved `[lat0, lng0, ...]` coordinates
   * with zero per-cell object allocations.
   */
  public static cellsToLatLngs(
    cells: BigInt64Array | readonly TriHexId[],
    out?: Float64Array
  ): Float64Array {
    return cellsToLatLngs(cells, out);
  }

  /**
   * Returns the center geographic coordinates (lat, lng) of a triangular cell
   */
  public static cellToLatLng(id: TriHexId): GeoCoord {
    return cellToLatLng(id);
  }

  /**
   * Returns the 3 spherical boundary vertices of the triangular cell
   */
  public static cellToBoundary(id: TriHexId): [GeoCoord, GeoCoord, GeoCoord] {
    return cellToBoundary(id);
  }

  /**
   * Returns the parent cell at a coarser resolution using exact bit-shift
   */
  public static cellToParent(id: TriHexId, targetResolution?: number): TriHexId {
    return cellToParent(id, targetResolution);
  }

  /**
   * Returns all immediate child cells at targetResolution
   */
  public static cellToChildren(id: TriHexId, targetResolution?: number): TriHexId[] {
    return cellToChildren(id, targetResolution);
  }

  /**
   * Returns the exact 1D contiguous range [startId, endId] of all descendant cells
   * at a finer targetResolution for instant B-Tree SQL index scans.
   */
  public static cellToChildrenRange(id: TriHexId, targetResolution: number): CellRange {
    return cellToChildrenRange(id, targetResolution);
  }

  /**
   * Returns the three cells sharing a complete edge with this triangular cell.
   * Guarantees 100% reciprocal symmetry and edge sharing across icosahedron seams.
   */
  public static getCellNeighbors(id: TriHexId): [TriHexId, TriHexId, TriHexId] {
    return getCellNeighbors(id);
  }

  /**
   * Returns the triangular edge-adjacency graph disk within radius k.
   */
  public static cellDisk(originId: TriHexId, radius: number): TriHexId[] {
    return cellDisk(originId, radius);
  }

  /**
   * Canonical alias for cellDisk: returns the triangular edge-adjacency graph disk within radius k.
   */
  public static getCellDisk(originId: TriHexId, radius: number): TriHexId[] {
    return getCellDisk(originId, radius);
  }

  /**
   * Canonical alias for cellToBoundary: returns the 3 spherical boundary vertices of the triangular cell.
   */
  public static getCellBoundary(id: TriHexId): [GeoCoord, GeoCoord, GeoCoord] {
    return getCellBoundary(id);
  }

  /**
   * Returns the center coordinate of a dual Voronoi cell (accepts either primal or dual ID)
   * without computing circumcenters or neighbors.
   */
  public static dualCellToLatLng(id: TriHexId): GeoCoord {
    return dualCellToLatLng(id);
  }

  /**
   * Constructs the genuine spherical Voronoi dual cell (HexDual) for this cell.
   * Returns 6 spherical circumcenter vertices for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  public static getHexDual(id: TriHexId): HexDual {
    return getHexDual(id);
  }

  /**
   * Returns the exact neighbor cells in the spherical Voronoi dual graph.
   * Returns 6 neighbors for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  public static getHexNeighbors(id: TriHexId): TriHexId[] {
    return getHexNeighbors(id);
  }

  /**
   * Canonical alias for getHexNeighbors: returns exact neighbors in the spherical Voronoi dual lattice.
   * Degree 6 for regular hexagons, degree 5 for the 12 pentagonal Euler singularities.
   */
  public static getDualNeighbors(id: TriHexId): TriHexId[] {
    return getDualNeighbors(id);
  }

  /**
   * Returns the exact spherical Voronoi boundary coordinates of the dual cell
   * (6 vertices for regular hexagons, 5 vertices for pentagons).
   */
  public static getHexDualBoundary(id: TriHexId): GeoCoord[] {
    return getHexDualBoundary(id);
  }

  /**
   * Canonical alias for getHexDualBoundary: returns the perimeter coordinates of the spherical Voronoi dual cell.
   * (6 vertices for regular hexagons, 5 vertices for pentagons).
   */
  public static getDualBoundary(id: TriHexId): GeoCoord[] {
    return getDualBoundary(id);
  }

  /**
   * Expands a breadth-first search on the hexagonal Voronoi dual graph up to radius k.
   * Produces 7 cells at radius 1, and 19 cells at radius 2 for regular hexagonal regions.
   */
  public static hexRing(originId: TriHexId, radius: number): TriHexId[] {
    return hexRing(originId, radius);
  }

  /**
   * Canonical alias for hexRing: expands a BFS disk on the spherical Voronoi dual graph up to radius k.
   */
  public static getDualDisk(originId: TriHexId, radius: number): TriHexId[] {
    return getDualDisk(originId, radius);
  }

  /**
   * Returns all canonical spherical Voronoi dual cells at the given resolution.
   * Total count is exactly 10 * 4^R + 2 (Euler characteristic).
   */
  public static getResolutionDualCells(resolution: number): TriHexId[] {
    return getResolutionDualCells(resolution);
  }

  /**
   * Singleton road network topology partition registry
   */
  public static readonly topology: TopologyPartitionRegistry = defaultTopologyRegistry;

  /**
   * Compute topology-aware effective distance between two cells
   */
  public static effectiveDistance(
    idA: TriHexId,
    idB: TriHexId,
    params?: EffectiveDistanceParams,
    costMatrix?: Map<string, number>,
    registry: TopologyPartitionRegistry = defaultTopologyRegistry
  ): number {
    return effectiveDistance(idA, idB, params, costMatrix, registry);
  }

  /**
   * Calculate great-circle geodesic distance between two points in meters
   */
  public static geodesicDistance(coordA: GeoCoord, coordB: GeoCoord): number {
    return geodesicDistance(coordA, coordB);
  }

  /**
   * Extract the 12-bit topology cluster ID from the registry
   */
  public static getTopologyCluster(
    id: TriHexId,
    registry: TopologyPartitionRegistry = defaultTopologyRegistry
  ): number {
    return getTopologyCluster(id, registry);
  }

  /**
   * Sets a 12-bit topology cluster ID for a cell in the registry
   */
  public static setTopologyCluster(
    id: TriHexId,
    clusterId: number,
    registry: TopologyPartitionRegistry = defaultTopologyRegistry
  ): void {
    setTopologyCluster(id, clusterId, registry);
  }

  /**
   * Registers a topology cluster ID for the cell and returns the immutable TriHexId
   */
  public static withTopologyCluster(
    id: TriHexId,
    clusterId: number,
    registry: TopologyPartitionRegistry = defaultTopologyRegistry
  ): TriHexId {
    return withTopologyCluster(id, clusterId, registry);
  }

  /**
   * Check if two cells share the same road network partition cluster
   */
  public static isSameCluster(
    idA: TriHexId,
    idB: TriHexId,
    registry: TopologyPartitionRegistry = defaultTopologyRegistry
  ): boolean {
    return isSameCluster(idA, idB, registry);
  }

  /**
   * Converts a 64-bit TriHexId to a canonical 16-character lowercase hexadecimal string
   */
  public static cellToString(id: TriHexId): string {
    return cellToString(id);
  }

  /**
   * Parses a hexadecimal string into a 64-bit TriHexId with strict format validation
   */
  public static stringToCell(str: string): TriHexId {
    return stringToCell(str);
  }

  /**
   * Validates whether an input is a structurally sound 64-bit TriHexId
   */
  public static isValidCell(input: unknown): input is TriHexId {
    return isValidCell(input);
  }

  /**
   * JSON replacer function to safely serialize BigInt TriHexId values as hex strings
   */
  public static bigIntReplacer(key: string, value: unknown): unknown {
    return bigIntReplacer(key, value);
  }

  /**
   * Exports a triangular cell as an RFC 7946 GeoJSON Feature<Polygon>
   */
  public static cellToGeoJSON(
    id: TriHexId
  ): GeoJSONFeature<GeoJSONPolygonGeometry, CellFeatureProperties> {
    return cellToGeoJSON(id);
  }

  /**
   * Exports the hexagonal Voronoi dual of a cell as an RFC 7946 GeoJSON Feature<Polygon>
   */
  public static hexDualToGeoJSON(
    id: TriHexId
  ): GeoJSONFeature<GeoJSONPolygonGeometry, CellFeatureProperties> {
    return hexDualToGeoJSON(id);
  }

  /**
   * Bundles multiple TriHex cells into a standard GeoJSON FeatureCollection
   */
  public static cellsToGeoJSON(
    ids: TriHexId[],
    mode: 'triangle' | 'hexDual' = 'triangle'
  ): GeoJSONFeatureCollection<GeoJSONPolygonGeometry, CellFeatureProperties> {
    return cellsToGeoJSON(ids, mode);
  }

  /**
   * Rasterizes a polyline route into an ordered sequence of contiguous TriHex cells
   * using spherical great-circle interpolation (Slerp).
   */
  public static lineStringToCells(
    coordinates: GeoCoord[],
    resolution: number,
    topoCluster = 0
  ): TriHexId[] {
    return lineStringToCells(coordinates, resolution, topoCluster);
  }

  /**
   * Fills an arbitrary geographic polygon (with optional holes) with enclosing TriHex cells.
   */
  public static polygonToCells(
    coordinates: GeoCoord[] | GeoCoord[][],
    resolution: number,
    options?: RasterizePolygonOptions | number
  ): TriHexId[] {
    return polygonToCells(coordinates, resolution, options);
  }

  /**
   * Accelerated hierarchical quadtree polyfill for arbitrary polygons
   */
  public static polygonToCellsHierarchical(
    coordinates: GeoCoord[] | GeoCoord[][],
    resolution: number,
    options?: RasterizePolygonOptions | number
  ): TriHexId[] {
    return polygonToCellsHierarchical(coordinates, resolution, options);
  }

  /**
   * Directly rasterizes an arbitrary polygon into a maximally compacted set of mixed-resolution cells
   */
  public static polygonToCompactedCells(
    coordinates: GeoCoord[] | GeoCoord[][],
    resolution: number,
    options?: RasterizePolygonOptions | number
  ): TriHexId[] {
    return polygonToCompactedCells(coordinates, resolution, options);
  }

  /**
   * Constructs a canonical 63-bit Directed Edge ID representing flow from origin to adjacent destination
   */
  public static getDirectedEdge(origin: TriHexId, destination: TriHexId): TriHexEdgeId {
    return getDirectedEdge(origin, destination);
  }

  /**
   * Returns the origin cell ID of a directed edge
   */
  public static getDirectedEdgeOrigin(edgeId: TriHexEdgeId): TriHexId {
    return getDirectedEdgeOrigin(edgeId);
  }

  /**
   * Returns the destination cell ID of a directed edge
   */
  public static getDirectedEdgeDestination(edgeId: TriHexEdgeId): TriHexId {
    return getDirectedEdgeDestination(edgeId);
  }

  /**
   * Returns the shared boundary segment between the origin and destination of a directed edge
   */
  public static getDirectedEdgeBoundary(edgeId: TriHexEdgeId): [GeoCoord, GeoCoord] {
    return getDirectedEdgeBoundary(edgeId);
  }

  /**
   * Returns true if the given value is a valid directed edge ID
   */
  public static isDirectedEdge(id: unknown): id is TriHexEdgeId {
    return isDirectedEdge(id);
  }

  /**
   * Returns the approximate circumradius in meters for cells at a given resolution
   */
  public static getResolutionCellRadius(resolution: number): number {
    return getResolutionCellRadius(resolution);
  }

  /**
   * Compacts a set of cells by hierarchically merging 4-sibling clusters with deterministic sorting.
   */
  public static compactCells(cells: TriHexId[]): TriHexId[] {
    return compactCells(cells);
  }

  /**
   * Expands compacted cells down to a uniform target resolution.
   */
  public static uncompactCells(cells: TriHexId[], targetResolution: number): TriHexId[] {
    return uncompactCells(cells, targetResolution);
  }

  /**
   * Unpack a 64-bit TriHexId into its individual components
   */
  public static unpack(id: TriHexId) {
    return unpackTriHexId(id);
  }

  /**
   * Pack component fields into a 64-bit TriHexId (strictly 63-bit non-negative)
   */
  public static pack(
    face: number,
    resolution: number,
    morton: bigint,
    _dualSector = 0,
    topoCluster = 0
  ): TriHexId {
    const cellId = packTriHexId(face, resolution, morton);
    if (topoCluster !== 0) {
      defaultTopologyRegistry.setCluster(cellId, topoCluster);
    }
    return cellId;
  }

  /**
   * Returns true if the cell is a dual Voronoi cell (Mode bit 53 is 1).
   */
  public static isDualCell(id: TriHexId): boolean {
    return isDualCellId(id);
  }

  /**
   * Returns true if the cell is a primal triangular cell (Mode bit 53 is 0).
   */
  public static isPrimalCell(id: TriHexId): boolean {
    return isPrimalCellId(id);
  }

  /**
   * Returns true if the cell is one of the 12 pentagonal Euler singularities in the dual Voronoi mesh.
   */
  public static isPentagon(id: TriHexId): boolean {
    return isPentagon(id);
  }

  /**
   * Returns the 12 canonical dual pentagonal cells at the given resolution.
   */
  public static getPentagonCells(resolution: number): TriHexId[] {
    return getPentagonCells(resolution);
  }

  /**
   * Extracts the resolution level (0 to 15) from a TriHexId.
   */
  public static getCellResolution(id: TriHexId): number {
    return getCellResolution(id);
  }

  /**
   * Extracts the icosahedron face index (0 to 19) from a TriHexId.
   */
  public static getCellFace(id: TriHexId): number {
    return getCellFace(id);
  }

  /**
   * Directly projects geographic coordinates to the enclosing spherical Voronoi dual cell.
   */
  public static latLngToDualCell(lat: number, lng: number, resolution: number): TriHexId {
    return latLngToDualCell(lat, lng, resolution);
  }

  /**
   * Returns the 3 spherical Voronoi dual cells corresponding to the 3 vertices of a primal triangle.
   */
  public static primalToDualCells(id: TriHexId): [TriHexId, TriHexId, TriHexId] {
    return primalToDualCells(id);
  }

  /**
   * Returns all incident primal triangular cells meeting at the vertex of a dual Voronoi cell.
   * Returns 6 primal triangles for regular hexagons, and 5 for the 12 pentagonal singularities.
   */
  public static dualToPrimalCells(id: TriHexId): TriHexId[] {
    return dualToPrimalCells(id);
  }

  /**
   * Returns all outgoing canonical 63-bit directed edge IDs originating from a given cell.
   */
  public static originToDirectedEdges(origin: TriHexId): TriHexEdgeId[] {
    return originToDirectedEdges(origin);
  }

  /**
   * Returns the spherical great-circle length (in meters) of a directed edge boundary.
   */
  public static getDirectedEdgeLength(edgeId: TriHexEdgeId): number {
    return getDirectedEdgeLength(edgeId);
  }

  /**
   * Returns concentric ring shells of spherical Voronoi dual cells partitioned by graph distance.
   */
  public static hexRingDistances(originId: TriHexId, radius: number): TriHexId[][] {
    return hexRingDistances(originId, radius);
  }

  /**
   * Returns concentric ring shells of primal triangular cells partitioned by graph distance.
   */
  public static cellDiskDistances(originId: TriHexId, radius: number): TriHexId[][] {
    return cellDiskDistances(originId, radius);
  }

  /**
   * Computes the discrete topological grid distance (number of cell hops) between two cells.
   */
  public static gridDistance(
    origin: TriHexId,
    destination: TriHexId,
    options?: GridDistanceOptions
  ): number {
    return gridDistance(origin, destination, options);
  }

  /**
   * Computes the discrete shortest grid path of contiguous cells between origin and destination.
   */
  public static gridPath(
    origin: TriHexId,
    destination: TriHexId,
    options?: GridDistanceOptions
  ): TriHexId[] {
    return gridPath(origin, destination, options);
  }

  /**
   * Computes the exact solid angle (in steradians) of a spherical triangle using Van Oosterom & Strackee formula.
   */
  public static sphericalExcess(
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number]
  ): number {
    return sphericalExcess(v1, v2, v3);
  }

  /**
   * Computes the exact spherical surface area of any spherical polygon boundary.
   */
  public static sphericalPolygonArea(coordinates: GeoCoord[], unit?: AreaUnit): number {
    return sphericalPolygonArea(coordinates, unit);
  }

  /**
   * Computes the exact spherical surface area of any TriHex cell (primal triangle or dual Voronoi cell).
   */
  public static cellArea(id: TriHexId, unit?: AreaUnit): number {
    return cellArea(id, unit);
  }

  /**
   * Computes the exact spherical perimeter (total boundary edge length) of a TriHex cell.
   */
  public static cellPerimeter(id: TriHexId, unit?: LengthUnit): number {
    return cellPerimeter(id, unit);
  }

  /**
   * Returns the theoretical average surface area of cells at a given resolution.
   */
  public static getResolutionAvgArea(
    resolution: number,
    mode?: 'triangle' | 'hexDual',
    unit?: AreaUnit
  ): number {
    return getResolutionAvgArea(resolution, mode, unit);
  }

  /**
   * Returns the theoretical average edge length of primal triangular cells at a given resolution.
   */
  public static getResolutionAvgEdgeLength(resolution: number, unit?: LengthUnit): number {
    return getResolutionAvgEdgeLength(resolution, unit);
  }

  /**
   * Dissolves a collection of TriHex cells into a standard RFC 7946 GeoJSON MultiPolygon geometry.
   */
  public static cellsToMultiPolygon(
    cells: TriHexId[],
    mode?: 'triangle' | 'hexDual'
  ): GeoJSONMultiPolygonGeometry {
    return cellsToMultiPolygon(cells, mode);
  }

  /**
   * Dissolves a collection of TriHex cells into an RFC 7946 GeoJSON Feature<MultiPolygon>.
   */
  public static cellsToMultiPolygonFeature(
    cells: TriHexId[],
    properties?: Record<string, unknown>,
    mode?: 'triangle' | 'hexDual'
  ): GeoJSONFeature<GeoJSONMultiPolygonGeometry> {
    return cellsToMultiPolygonFeature(cells, properties, mode);
  }

  /**
   * Computes the exact RFC 7946 bounding box `[minLng, minLat, maxLng, maxLat]` of a single cell.
   */
  public static cellToBBox(id: TriHexId, mode?: 'triangle' | 'hexDual'): BBox {
    return cellToBBox(id, mode);
  }

  /**
   * Computes the minimum RFC 7946 bounding box enclosing a set of TriHex cells.
   */
  public static cellsToBBox(cells: TriHexId[], mode?: 'triangle' | 'hexDual'): BBox {
    return cellsToBBox(cells, mode);
  }

  /**
   * Computes the area-weighted (or custom-weighted) spherical centroid of a set of TriHex cells.
   */
  public static cellsToCentroid(cells: TriHexId[], options?: CellsToCentroidOptions): GeoCoord {
    return cellsToCentroid(cells, options);
  }

  /**
   * Returns all primal TriHex cells covering an RFC 7946 bounding box at the given resolution.
   */
  public static bboxToCells(
    bbox: BBox,
    resolution: number,
    options?: RasterizePolygonOptions
  ): TriHexId[] {
    return bboxToCells(bbox, resolution, options);
  }

  /**
   * Converts an array of TriHexIds into a validated `BigInt64Array` for zero-copy Arrow/Parquet use.
   */
  public static cellsToBigInt64Array(cells: TriHexId[]): BigInt64Array {
    return cellsToBigInt64Array(cells);
  }

  /**
   * Converts a `BigInt64Array` back into a validated array of TriHexIds.
   */
  public static bigInt64ArrayToCells(arr: BigInt64Array): TriHexId[] {
    return bigInt64ArrayToCells(arr);
  }

  /**
   * Partitions a set of TriHex cells into connected components over the discrete adjacency graph.
   */
  public static connectedComponents(
    cells: TriHexId[],
    options?: ConnectedComponentsOptions
  ): TriHexId[][] {
    return connectedComponents(cells, options);
  }

  /**
   * Runs DBSCAN directly on the discrete TriHex adjacency graph using k-disk neighborhoods.
   */
  public static latticeDBSCAN(
    points: LatticePoint[],
    options: LatticeDBSCANOptions
  ): LatticeDBSCANResult {
    return latticeDBSCAN(points, options);
  }

  /**
   * Applies discrete kernel smoothing / KDE over the TriHex adjacency graph.
   */
  public static smoothCellValues(
    values: Map<TriHexId, number>,
    options: SmoothCellValuesOptions
  ): Map<TriHexId, number> {
    return smoothCellValues(values, options);
  }

  /**
   * Computes the spherical convex hull of a set of TriHex cells as a GeoJSON Polygon.
   */
  public static cellsToConvexHull(
    cells: TriHexId[],
    options?: CellsToConvexHullOptions
  ): GeoJSONPolygonGeometry {
    return cellsToConvexHull(cells, options);
  }

  /**
   * Resamples a geographic raster onto TriHex cells at the target resolution.
   */
  public static rasterToCells(
    raster: RasterSource,
    resolution: number,
    options?: RasterToCellsOptions
  ): Map<TriHexId, number> {
    return rasterToCells(raster, resolution, options);
  }

  /**
   * Computes summary zonal statistics over the union of the provided TriHex cells.
   */
  public static zonalStats(
    cells: TriHexId[],
    raster: RasterSource,
    options?: ZonalStatsOptions
  ): ZonalStatsResult {
    return zonalStats(cells, raster, options);
  }

  /**
   * Computes the Unix epoch bucket index for a timestamp and granularity.
   */
  public static timeBucket(
    ts: number | Date,
    granularity: TimeGranularity,
    epochOffsetMs?: number
  ): bigint {
    return timeBucket(ts, granularity, epochOffsetMs);
  }

  /**
   * Converts a bucket index back to its inclusive start Unix timestamp in milliseconds.
   */
  public static bucketStartMs(
    bucket: bigint,
    granularity: TimeGranularity,
    epochOffsetMs?: number
  ): number {
    return bucketStartMs(bucket, granularity, epochOffsetMs);
  }

  /**
   * Returns true if `id` is a tagged 63-bit `packed64` SpaceTimeKey (bit 62 = 1, bit 63 = 0).
   */
  public static isPackedSpaceTimeKey(id: unknown): id is bigint {
    return isPackedSpaceTimeKey(id);
  }

  /**
   * Encodes a spatial cell ID and timestamp into a space-time key (`composite`, `int128`, or `packed64`).
   */
  public static toSpaceTimeKey(
    cell: TriHexId,
    ts: number | Date,
    granularity: TimeGranularity,
    scheme?: 'composite',
    options?: SpaceTimeKeyOptions
  ): CompositeSpaceTimeKey;
  public static toSpaceTimeKey(
    cell: TriHexId,
    ts: number | Date,
    granularity: TimeGranularity,
    scheme: 'int128' | 'packed64',
    options?: SpaceTimeKeyOptions
  ): bigint;
  public static toSpaceTimeKey(
    cell: TriHexId,
    ts: number | Date,
    granularity: TimeGranularity,
    scheme: SpaceTimeScheme = 'composite',
    options?: SpaceTimeKeyOptions
  ): CompositeSpaceTimeKey | bigint {
    if (scheme === 'composite') {
      return toSpaceTimeKey(cell, ts, granularity, 'composite', options);
    }
    return toSpaceTimeKey(cell, ts, granularity, scheme, options);
  }

  /**
   * Decodes a space-time key back into its validated `{ cell, bucket }` components.
   */
  public static fromSpaceTimeKey(
    key: CompositeSpaceTimeKey | bigint,
    scheme?: SpaceTimeScheme
  ): CompositeSpaceTimeKey {
    return fromSpaceTimeKey(key, scheme);
  }

  /**
   * Serializes a 128-bit `int128` SpaceTimeKey to a canonical 32-character lowercase hex string.
   */
  public static spaceTimeKeyToHex(key128: bigint): string {
    return spaceTimeKeyToHex(key128);
  }

  /**
   * Parses a 32-character hex string into a validated 128-bit `int128` SpaceTimeKey.
   */
  public static hexToSpaceTimeKey(hexStr: string): bigint {
    return hexToSpaceTimeKey(hexStr);
  }

  /**
   * Computes space-time query bounds covering `[tStart, tEnd]` over a cell (or descendant range for `composite`).
   */
  public static spaceTimeRange(
    cell: TriHexId,
    targetResolution: number,
    tStart: number | Date,
    tEnd: number | Date,
    granularity: TimeGranularity,
    scheme: 'composite',
    options?: SpaceTimeKeyOptions
  ): CompositeSpaceTimeRange;
  public static spaceTimeRange(
    cell: TriHexId,
    targetResolution: number,
    tStart: number | Date,
    tEnd: number | Date,
    granularity: TimeGranularity,
    scheme: 'int128' | 'packed64',
    options?: SpaceTimeKeyOptions
  ): IntSpaceTimeRange;
  public static spaceTimeRange(
    cell: TriHexId,
    targetResolution: number,
    tStart: number | Date,
    tEnd: number | Date,
    granularity: TimeGranularity,
    scheme: SpaceTimeScheme,
    options?: SpaceTimeKeyOptions
  ): CompositeSpaceTimeRange | IntSpaceTimeRange {
    if (scheme === 'composite') {
      return spaceTimeRange(
        cell,
        targetResolution,
        tStart,
        tEnd,
        granularity,
        'composite',
        options
      );
    }
    return spaceTimeRange(cell, targetResolution, tStart, tEnd, granularity, scheme, options);
  }

  /**
   * Formats a Redis Cluster hash-tagged space-time key aligned with `src/dispatch.ts`.
   */
  public static formatSpaceTimeRedisKey(
    cityId: string,
    cellId: TriHexId,
    bucket: bigint,
    shardResolution?: number
  ): string {
    return formatSpaceTimeRedisKey(cityId, cellId, bucket, shardResolution);
  }

  /**
   * Encodes a timestamped GPS trajectory into a compact lossless binary buffer.
   */
  public static encodeTrajectory(
    points: TrajectoryPoint[],
    resolution: number,
    options?: EncodeTrajectoryOptions
  ): Uint8Array {
    return encodeTrajectory(points, resolution, options);
  }

  /**
   * Compresses pre-aggregated `TrajectoryRun[]` into a compact binary buffer.
   */
  public static compressRuns(runs: TrajectoryRun[]): Uint8Array {
    return compressRuns(runs);
  }

  /**
   * Decodes a binary trajectory buffer back into its exact `TrajectoryRun[]` sequence.
   */
  public static decodeTrajectory(bytes: Uint8Array): TrajectoryRun[] {
    return decodeTrajectory(bytes);
  }

  /**
   * Converts parallel `GeoCoord[]` and timestamp arrays into `TrajectoryPoint[]`.
   */
  public static routeToGeoPoints(route: GeoCoord[], timestampsMs: number[]): TrajectoryPoint[] {
    return routeToGeoPoints(route, timestampsMs);
  }

  /**
   * Builds a 4D spatio-temporal safety / ETA corridor around a planned route.
   */
  public static routeCorridor(
    route: GeoCoord[],
    resolution: number,
    options: RouteCorridorOptions
  ): RouteCorridor {
    return routeCorridor(route, resolution, options);
  }

  /**
   * Checks live `(cell, t)` status (`ON_ROUTE`, `OFF_ROUTE`, `EARLY`, `LATE`) against a corridor.
   */
  public static checkCorridorStatus(
    corridor: RouteCorridor,
    cell: TriHexId,
    t: number
  ): CorridorStatus {
    return checkCorridorStatus(corridor, cell, t);
  }

  /**
   * Returns `true` if `(cell, t)` falls within both spatial and temporal bounds of a corridor.
   */
  public static isInCorridor(corridor: RouteCorridor, cell: TriHexId, t: number): boolean {
    return isInCorridor(corridor, cell, t);
  }

  /**
   * Returns `true` if `a` and `b` represent the exact same cell.
   */
  public static cellEquals(a: TriHexId, b: TriHexId): boolean {
    return cellEquals(a, b);
  }

  /**
   * Returns `true` if cell `a` completely contains cell `b` (exact and integer-only for primal cells).
   */
  public static cellContains(a: TriHexId, b: TriHexId): boolean {
    return cellContains(a, b);
  }

  /**
   * Returns `true` if cell `a` lies completely within cell `b`.
   */
  public static cellWithin(a: TriHexId, b: TriHexId): boolean {
    return cellWithin(a, b);
  }

  /**
   * Returns `true` if cells `a` and `b` share interior area.
   */
  public static cellIntersects(a: TriHexId, b: TriHexId): boolean {
    return cellIntersects(a, b);
  }

  /**
   * Returns `true` if cells `a` and `b` share boundary edge(s) or vertex(es) without interior overlap.
   */
  public static cellTouches(a: TriHexId, b: TriHexId): boolean {
    return cellTouches(a, b);
  }

  /**
   * Returns `true` if cells `a` and `b` neither intersect nor touch.
   */
  public static cellDisjoint(a: TriHexId, b: TriHexId): boolean {
    return cellDisjoint(a, b);
  }

  /**
   * Returns `true` if any cell in `setA` intersects any cell in `setB` (supports compacted primal sets).
   */
  public static cellSetsIntersect(setA: TriHexId[], setB: TriHexId[]): boolean {
    return cellSetsIntersect(setA, setB);
  }

  /**
   * Returns `true` if `candidate` is covered by at least one cell in `set`.
   */
  public static cellSetContainsCell(set: TriHexId[], candidate: TriHexId): boolean {
    return cellSetContainsCell(set, candidate);
  }

  /**
   * Returns `true` if every cell in `inner` is contained within some cell of `outer`.
   */
  public static cellSetContains(outer: TriHexId[], inner: TriHexId[]): boolean {
    return cellSetContains(outer, inner);
  }

  /**
   * Formats a `TriHexId` as an OGC-style textual zone identifier (`T-...` or `H-...`).
   */
  public static cellToZoneId(id: TriHexId): string {
    return cellToZoneId(id);
  }

  /**
   * Parses a textual TriHex zone identifier back into a validated `TriHexId`.
   */
  public static zoneIdToCell(zoneId: string): TriHexId {
    return zoneIdToCell(zoneId);
  }

  /**
   * Formats a `TriHexId` as a proposed OGC DGGRS URI (`urn:ogc:dggrs:trihex:{zoneId}`).
   */
  public static cellToZoneURI(id: TriHexId): string {
    return cellToZoneURI(id);
  }

  /**
   * Parses a proposed OGC DGGRS URI back into a validated `TriHexId`.
   */
  public static zoneURIToCell(uri: string): TriHexId {
    return zoneURIToCell(uri);
  }

  /** Proposed OGC DGGRS URI prefix for TriHex zone identifiers. */
  public static readonly ZONE_URI_PREFIX = TRIHEX_ZONE_URI_PREFIX;

  /**
   * Creates an instance of the Multi-Tier Mobility Dispatch Engine
   */
  public static createDispatchEngine(options?: DispatchEngineOptions): DispatchEngine {
    return new DispatchEngine(options);
  }
}

// Re-export all sub-modules and types
export * from './adjacency';
export * from './analytics';
export * from './bounds';
export * from './candidate-recall';
export * from './compaction';
export * from './constants';
export * from './corridor';
export * from './directed-edge';
export * from './dispatch';
export * from './geojson';
export * from './grid-traversal';
export * from './hex-dual';
export * from './icosahedron';
export * from './network-metric';
export * from './predicates';
export * from './rasterization';
export * from './routing';
export * from './serialization';
export * from './spacetime';
export * from './spatial-metrics';
export * from './spatial-union';
export * from './topology';
export * from './trajectory';
export * from './triangle-quadtree';
export * from './types';
export * from './validation';
export * from './zone-id';

// Functional export alias
export const latLngToCell = TriHex.latLngToCell;

export default TriHex;

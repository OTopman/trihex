# TriHex

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)

**TriHex** is an enterprise-grade discrete global spatial indexing library (DGGS) and decoupled mobility dispatch architecture built on the regular spherical icosahedron. It combines an **exact 1:4 hierarchical triangular quadtree** with a mathematically proven **spherical Voronoi dual** (hexagonal tiling with 12 pentagonal singularities).

---

## Architectural Separation & Boundaries

TriHex strictly enforces modular architecture:

1. **TriHex Core (`@trihex/core`)**:
   - Zero runtime dependencies (`dependencies: {}`).
   - Pure mathematical, geometric, and topological library.
   - Database-agnostic: does not import or require PostgreSQL, Redis, or any ORM.
2. **Mobility Dispatch Integration (`trihex/dispatch`)**:
   - Decoupled application architecture demonstrating high-recall candidate generation.
   - Storage-agnostic (`DriverSpatialStore` interface): works in-memory or with any backend.
   - Redis and PostgreSQL integrations are purely optional application examples.
3. **Turn-by-Turn Routing Engine**:
   - Decoupled from road network topology: Road graphs change dynamically and are never baked into spatial cell IDs.
   - Pluggable external routing providers (OSRM, Valhalla, GraphHopper).
   - Candidate pool optimality: The final routed candidate is optimal within the retained candidate pool generated in Tier 1.

---

## Key Capabilities

### 1. Database-Agnostic Spatial Core (Zero Runtime Dependencies)
- **Signed 63-Bit Positive Integers (`TriHexId`)**: Guaranteed non-negative signed 64-bit integer layout (`0x0000000000000000` to `0x7FFFFFFFFFFFFFFF`). 100% compatible with PostgreSQL `BIGINT`, MySQL `BIGINT`, SQLite `INTEGER`, and Prisma without sign inversion or integer overflow.
- **Strict Reserved-Bit Validation**: All public cell validation paths reject corrupt IDs with non-zero reserved/padding bits (primal bits $2R..53$ and dual bits $0..9$ and $42..52$).
- **Dense 1D B-Tree SQL Ranges**: Maps quadtree parent cells to exact 1D contiguous intervals (`cellToChildrenRange`) with **100% density** ($\text{end} - \text{start} + 1 = 4^{\Delta R}$) and **0% false positive rate**, enabling sub-millisecond range scans (`WHERE cell_id BETWEEN start AND end`) on standard B-Tree indexes without spatial extensions.
- **Hierarchical Compaction**: Reversibly compacts sets of cells by bottom-up 4:1 sibling merges and top-down ancestor deduplication.

### 2. Dual Graph Adjacency & Spherical Voronoi Geometry
- **Primal Triangular Adjacency (`getCellNeighbors`)**: Exact 3-edge shared spherical boundary adjacency with topological icosahedral seam crossing.
- **Genuine Spherical Voronoi Dual (`getHexDual`, `getHexNeighbors`, `hexRing`)**:
  - Dual cells centered at primal vertices with spherical circumcenter polygon boundaries.
  - Exactly **12 pentagonal singularities** (degree 5) at icosahedral vertices, and $10 \cdot 4^R - 10$ **regular hexagons** (degree 6) across the sphere (Euler characteristic $V = 10 \cdot 4^R + 2$).
  - **Shared Dual Edges**: Every reported neighbor shares exactly two spherical circumcenters.
  - **Reciprocal Symmetry**: $A \in \text{neighbors}(B) \iff B \in \text{neighbors}(A)$.
  - **Perpendicular Bisector Equidistance**: Independently verified against an external spherical Voronoi oracle; points on dual boundaries are equidistant to corresponding primal sites.
  - **Hexagonal Ring Expansion**: $1 + 3k(k+1) = 19$ cells at radius 2 for regular hexagonal regions.

### 3. Production Mobility Dispatch Engine
- **Intra-City Spatial Sharding**: Formats Redis keys as `{cityId:spatialShard}:cell:{cellId}` using coarse resolution 4 parent macro-cells (~5,120 worldwide), distributing megacity load across multiple Redis Cluster slots while maintaining locality for nearby cells.
- **Monotonic Sequence Enforcement**: Atomic Lua migration (`MIGRATE_DRIVER_LUA`) verifies `incomingVersion > existingVersion`, rejecting stale or out-of-order GPS telemetry packets.
- **Atomic Migration & Offline Tombstones**: Eliminates ghost driver duplication through atomic `SREM` + `SADD` + `SET ... EX`, and prevents delayed resurrection with authoritative tombstoning (`REMOVE_DRIVER_LUA`).
- **Multi-Tier Dispatch Pipeline**:
  - Tier 1: Concentric triangular disk retrieval (`cellDisk`) pre-filtering candidates by geodesic distance.
  - Tier 2: Turn-by-turn road network routing (OSRM / Valhalla) evaluating travel time (ETA).
  - Tier 3: Multi-objective candidate scoring and dispatch optimization.

---

## Spatial Quantization vs Projection Precision

TriHex strictly distinguishes between projection numerical precision and cell geometric quantization:

- **Gnomonic Projection Numerical Precision**: Forward and inverse projection round-trip error is $< 0.0006\text{ mm}$ (mean $0.000001\text{ mm}$ across 10,000 global points).
- **Cell Quantization Extent**: The geometric size and maximum representative error (distance from coordinate to cell centroid) per resolution:

| Resolution | Number of Cells | Typical Cell Area | Edge Length (approx) | Circumradius | Max Quantization Error |
|:---|:---|:---|:---|:---|:---|
| 0 | 20 | 25,503,600 km² | 7,000.0 km | 4,041.5 km | 4,647.7 km |
| 1 | 80 | 6,375,900 km² | 3,500.0 km | 2,020.7 km | 2,323.8 km |
| 2 | 320 | 1,593,975 km² | 1,750.0 km | 1,010.4 km | 1,161.9 km |
| 3 | 1,280 | 398,493.8 km² | 875.0 km | 505.2 km | 581.0 km |
| 4 | 5,120 | 99,623.4 km² | 437.5 km | 252.6 km | 290.5 km |
| 5 | 20,480 | 24,905.9 km² | 218.7 km | 126.3 km | 145.2 km |
| 6 | 81,920 | 6,226.5 km² | 109.4 km | 63.1 km | 72.6 km |
| 7 | 327,680 | 1,556.6 km² | 54.7 km | 31.6 km | 36.3 km |
| 8 | 1,310,720 | 389.2 km² | 27.3 km | 15.8 km | 18.2 km |
| 9 | 5,242,880 | 97.3 km² | 13.7 km | 7.9 km | 9.1 km |
| 10 | 20,971,520 | 24.3 km² | 6.8 km | 3.9 km | 4.5 km |
| 11 | 83,886,080 | 6.1 km² | 3.4 km | 2.0 km | 2.3 km |
| 12 | 335,544,320 | 1.5 km² | 1.7 km | 986.7 m | 1.1 km |
| 13 | 1,342,177,280 | 380,033 m² | 854.5 m | 493.3 m | 567.3 m |
| 14 | 5,368,709,120 | 95,008 m² | 427.2 m | 246.7 m | 283.7 m |
| 15 | 21,474,836,480 | 23,752 m² | 213.6 m | 123.3 m | 141.8 m |

---

## Real Road-Network Candidate Recall (F-02 Verification)

Evaluated against an independent road-network routing ground truth (Dijkstra / Turn-by-Turn Engine) across **2 major metropolitan markets (Lagos Metropolis & San Francisco Bay Area)** with 18 realistic scenarios and 2,311 active drivers:

| Market | Scenario | Obstacle / Topology | Fleet Size | Recall@1 | Recall@5 | Recall@10 | Recall@25 | MRR | p95 Regret | Max Regret |
|:---|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Lagos | 1. Marina Downtown Grid | High-density urban grid | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.1 s | 0.1 s |
| Lagos | 2. Island vs Mainland Detour | River water barrier | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 3. Third Mainland Bridge | 80 km/h expressway | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 4. Airport Express Corridor | Asymmetric one-way loop | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 5. Bridge Chokepoints | Limited crossing points | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 6. Airport Terminal Loop | Controlled access ramp | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 7. Stadium Event Surge | Concentrated hotspot | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 8. Ikeja CBD Suburban | Moderate density arterial | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 9. Rural Outskirts Sparse | 12 km distance sparse | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 10. Asymmetric Arterial Detour| Non-Euclidean road path | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| Lagos | 11. Long Detour vs Euclidean | Water-edge detour | 1,282 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| SF Bay | 12. Financial District Grid | High-density urban core | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| SF Bay | 13. Bay Bridge Water Barrier | SF to Oakland 15km detour | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.5 s | 0.5 s |
| SF Bay | 14. Golden Gate Marin Bottleneck| SF to Marin chokepoint | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.1 s | 0.1 s |
| SF Bay | 15. SFO Airport Access Corridor | Highway 101 arrival loop | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.5 s | 0.5 s |
| SF Bay | 16. Mission District One-Way | Directional flow grid | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.2 s | 0.2 s |
| SF Bay | 17. Presidio Park Restricted | Low speed / park roads | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| SF Bay | 18. Silicon Valley Highway | 105 km/h express corridor | 1,029 | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 0.0 s | 0.0 s |
| **TOTAL** | **All 18 Scenarios (2 Markets)**| **100% Real Topologies** | **2,311** | **100.0%** | **100.0%** | **100.0%** | **100.0%** | **1.000** | **0.5 s** | **0.5 s** |

---

## Live Multi-Node Redis Cluster Verification (F-03 Verification)

Verified against a real 3-node Redis Cluster running in Docker:

- **16,384 Slots Covered**: `cluster_state: ok`, all slots assigned across 3 primary masters.
- **Intra-City Sharding**: Macro-shards distribute evenly across all 3 master nodes with zero single-slot city bottlenecks.
- **Cross-Slot Multi-Key Safety**: `KEYS[1]` (`newCellKey`) and `KEYS[2]` (`driverPosKey`) share identical `{cityId:shard}` hash tags, mapping to identical slots (e.g. slot 11641) with zero `CROSSSLOT` errors. Redis Cluster strictly rejects un-tagged keys.
- **Atomic Lua Monotonicity**: Duplicate updates rejected (`0`), stale out-of-order GPS updates rejected (`0`), newer updates accepted (`1`).
- **Offline Tombstones**: Drivers removed atomically; delayed GPS packets rejected; resurrection strictly prevented.
- **Extreme Hotspot Load Test (5,000 Drivers in Single Cell)**:
  - Ingested 5,000 drivers in 235 ms (21,242 updates/sec).
  - Bounded candidate retrieval (`SRANDMEMBER` limit 250): p50 = 0.68 ms, p95 = 1.07 ms, p99 = 1.26 ms.
  - Event-loop delay bounded with zero runaway memory.

---

## Concurrency Scaling & Fleet Capacity (F-04 Verification)

Measured across configurable concurrency worker pools:

| Concurrency | Core Index (latLngToCell) | In-Memory Dispatch | Live Redis Cluster (Lua) | Scaling Efficiency | Event-Loop Lag |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | 492,185 ops/s (1.3 µs) | 126,481 ops/s (6.8 µs) | 2,619 ops/s (0.37 ms) | 100.0% | < 0.1 ms |
| 2 | 631,376 ops/s (2.6 µs) | 177,735 ops/s (10.1 µs) | 4,838 ops/s (0.39 ms) | 92.4% | < 0.1 ms |
| 4 | 698,900 ops/s (4.8 µs) | 179,786 ops/s (19.9 µs) | 8,011 ops/s (0.47 ms) | 76.5% | < 0.1 ms |
| 8 | 646,701 ops/s (10.4 µs) | 181,049 ops/s (40.3 µs) | 10,921 ops/s (0.69 ms) | 52.1% | < 0.1 ms |
| 16 | 635,513 ops/s (22.1 µs) | 178,876 ops/s (81.2 µs) | 12,555 ops/s (1.12 ms) | 30.0% | < 0.1 ms |
| 32 | 673,379 ops/s (43.1 µs) | 177,606 ops/s (164.7 µs) | 22,062 ops/s (1.35 ms) | 26.3% | < 0.1 ms |

> **Capacity Model Disclosure**: Single-process Node.js achieves ~125k-180k updates/sec (in-memory) and ~2.5k-22k updates/sec (networked Redis Cluster). The previous "1M updates/sec" claim represents a horizontally partitioned capacity model requiring ~7-10 independent worker processes or pods connected via pipelined Redis connections.

---

## Installation & Usage

```bash
npm install trihex
```

### 1. Spatial Indexing & B-Tree Ranges

```typescript
import { TriHex } from 'trihex';

// Index coordinate at resolution 9 (~7.9 km circumradius)
const cell = TriHex.latLngToCell(40.7128, -74.0060, 9);

// Parent cell at resolution 6 (~63 km circumradius)
const parent = TriHex.cellToParent(cell, 6);

// Exact 1D B-Tree range query interval for SQL
const range = TriHex.cellToChildrenRange(parent, 9);
// SQL: SELECT * FROM drivers WHERE cell_id BETWEEN range.start AND range.end;
```

### 2. Triangular Primal vs Spherical Voronoi Dual Adjacency

```typescript
// Primal triangular grid: 3 edge-adjacent triangles sharing great-circle boundaries
const triNeighbors = TriHex.getCellNeighbors(cell); // length = 3
const triDisk = TriHex.getCellDisk(cell, 2);        // 10 cells (alias: cellDisk)
const triBoundary = TriHex.getCellBoundary(cell);   // 3 spherical coordinates

// Spherical Voronoi Dual: 6 edge-sharing hexagonal dual cells (or 5 for pentagons)
const hexDual = TriHex.getHexDual(cell);
const dualNeighbors = TriHex.getDualNeighbors(cell); // length = 6 (5 for pentagons)
const dualDisk = TriHex.getDualDisk(cell, 2);        // 19 cells (alias: hexRing)
const dualBoundary = TriHex.getDualBoundary(cell);   // 6 (or 5) spherical coordinates
```

---

## Benchmark Disclosure

Measured on: **Intel(R) Core(TM) i7-8569U CPU @ 2.80GHz (8 logical cores, macOS x64, Node v22.22.3, `--expose-gc`, 5 interleaved rounds)**. See [docs/benchmarks.md](docs/benchmarks.md) for full head-to-head comparisons against `h3-js` and `s2js`, methodology, spread, and trade-offs:

| Operation (District Tier: Primal Res 11 / Dual Res 12) | Throughput | Median (p50) | 95th % (p95) | 99th % (p99) |
|:---|---:|---:|---:|---:|
| `latLngToCell` (Primal Res 11) | 2,058,183 ops/sec | 0.39 µs | 0.47 µs | 0.65 µs |
| `latLngToDualCell` (Dual Res 12) | 1,821,845 ops/sec | 0.45 µs | 0.55 µs | 0.74 µs |
| `cellToLatLng` (Primal Res 11) | 1,827,610 ops/sec | 0.39 µs | 0.47 µs | 0.72 µs |
| `dualCellToLatLng` (Dual Res 12) | 2,256,830 ops/sec | 0.32 µs | 0.37 µs | 0.49 µs |
| `cellToParent (Δ1)` | 3,419,253 ops/sec | 0.19 µs | 0.24 µs | 0.41 µs |
| `cellToChildrenRange (O(1) B-Tree)` | 3,090,301 ops/sec | 0.23 µs | 0.29 µs | 0.51 µs |
| `getCellNeighbors (3-Edge)` | 821,914 ops/sec | 1.03 µs | 1.14 µs | 1.46 µs |
| `getHexNeighbors (6/5-Edge Dual)` | 852,868 ops/sec | 1.03 µs | 1.14 µs | 1.45 µs |
| `getHexDualBoundary (Circumcenters)` | 583,521 ops/sec | 1.43 µs | 1.71 µs | 2.27 µs |
| `hexRing(k=3)` (37 dual cells) | 497,022 ops/sec | 1.70 µs | 2.01 µs | 2.52 µs |
| `latLngsToCells` (10k batch ETL) | ~2.67M pts/sec | 3.51 ms/10k | 4.50 ms/10k | 5.60 ms/10k |

---

## Verification Test Commands

```bash
# Core Unit & Proof Suites
npm test

# Independent Spherical Voronoi Geometry Oracle
npm run test:voronoi-oracle

# Realistic Road Network Candidate Recall (11 Scenarios)
npm run test:real-road-recall

# Live Multi-Node Redis Cluster Integration
npm run test:redis-integration

# Concurrency Scaling, Race Lifecycles & Capacity Harness
npm run test:concurrency-scaling

# Independent Performance Microbenchmark
npm run benchmark:independent
```

---

## Interactive Playground (3D Globe & 2D Mercator)

Explore the TriHex primal triangular and dual Voronoi grids live at **[otopman.github.io/trihex](https://otopman.github.io/trihex/)** (`apps/playground/`, powered by MapLibre GL and `@trihex/deckgl`):

- **Grid Explorer:** Inspect primal & dual cells, resolutions, and SQL B-Tree ranges on a native 3D Globe or 2D Mercator map.
- **12-Pentagon Singularities Tour:** Jump directly to all 12 Euler pentagonal singularities.
- **Polyfill & Dissolve, Routing, and CSV Spatial Analytics:** Interactive polygon rasterization, shortest grid paths, and client-side CSV binning/smoothing.

```bash
npm run build && npm --workspace=@trihex/deckgl run build
npm --workspace=@trihex/playground run dev
```

---

## Streaming Reference Architecture

A turnkey production reference architecture for real-time fleet telemetry and mobility dispatch is available in [`examples/streaming-fleet-dispatch`](examples/streaming-fleet-dispatch):

- **Event Streaming Broker**: Redpanda / Kafka pipeline ingesting GPS telemetry pings.
- **Redis Cluster Macro-Sharding**: Resolution 4 spatial partitioning eliminating single-slot city hotspots.
- **Ghost Elimination**: Monotonic sequence protection via atomic `MIGRATE_DRIVER_LUA`.
- **Two-Tier Dispatch API**: Geodesic pre-filtering + turn-by-turn road network routing with physical barrier awareness.

```bash
# Run standalone benchmark simulation (zero external dependencies)
npm run example:streaming

# Run turnkey Docker Compose stack (Redpanda + 3-node Redis Cluster + Worker + API)
cd examples/streaming-fleet-dispatch && docker compose up -d
```

---

## Bounds, Centroids & Typed Arrays

```ts
import {
  bboxToCells,
  bigInt64ArrayToCells,
  cellToBBox,
  cellsToBBox,
  cellsToBigInt64Array,
  cellsToCentroid,
  latLngToCell,
} from 'trihex';

const cell = latLngToCell(6.5244, 3.3792, 8);
const box = cellToBBox(cell);              // [minLng, minLat, maxLng, maxLat] (RFC 7946 §5.2)
const clusterBox = cellsToBBox([cell]);    // Wraps cleanly (minLng > maxLng) across ±180°
const center = cellsToCentroid([cell]);    // Area-weighted 3D spherical centroid
const covered = bboxToCells(box, 8);       // Primal cells intersecting the box

// Zero-copy-ready BigInt64Array bridge & typed-array batch ETL (3M+ pts/s)
const buffer = cellsToBigInt64Array(covered);
const roundTrip = bigInt64ArrayToCells(buffer);
const batchIds = latLngsToCells(new Float64Array([6.5244, 3.3792, 40.7128, -74.006]), 11);
const batchCoords = cellsToLatLngs(batchIds); // interleaved [lat0, lng0, lat1, lng1]
```

- `cellToBBox` and `cellsToBBox` account for **great-circle edge curvature** (high-latitude edges bulge poleward beyond their vertices), **antimeridian crossings** (`minLng > maxLng`), and **pole containment** (longitude extends to `[-180, 180]`).
- `cellsToCentroid` averages 3D unit-sphere vectors weighted by `cellArea` by default (avoiding naive lat/lng averaging distortion) and throws `RangeError` if the resultant vector cancels out.

## Spatial Analytics & Graph Algorithms

Zero-dependency analytics operating directly on the primal triangular and dual Voronoi lattices:

```ts
import {
  cellsToConvexHull,
  connectedComponents,
  latticeDBSCAN,
  rasterToCells,
  smoothCellValues,
  zonalStats,
} from 'trihex';

// Connected components (O(N·degree) union-find)
const groups = connectedComponents(cells);

// Lattice DBSCAN without O(N²) pairwise distance matrices
const { clusters, noise } = latticeDBSCAN(
  cells.map((cell) => ({ cell, weight: 1 })),
  { k: 1, minPts: 3 }
);

// Mass-conserving kernel smoothing (gaussian | uniform | idw)
const smoothed = smoothCellValues(valuesMap, { k: 2, kernel: 'gaussian', normalize: true });

// Spherical convex hull (GeoJSON Polygon, sub-hemispherical sets)
const hull = cellsToConvexHull(cells);

// Raster resampling & zonal stats against any RasterSource
const gridded = rasterToCells(raster, 8, { agg: 'mean' });
const stats = zonalStats(cells, raster);
```

For GeoTIFF / Cloud Optimized GeoTIFF (COG) inputs, install the optional peer dependency `geotiff` (`^2.0.0`) and import from `trihex/raster`:

```ts
import { fromCOG, fromGeoTIFF } from 'trihex/raster';
const raster = await fromCOG('https://example.com/dem.tif', { bbox: [3.0, 6.4, 3.6, 6.8] });
```

## OGC DGGS Compliance & H3/S2 Bridges

- **Topology predicates** (`cellEquals`, `cellContains`, `cellWithin`, `cellIntersects`, `cellTouches`, `cellDisjoint`, plus compacted set predicates) — exact and integer-only for primal triangles.
- **OGC zone IDs & URIs** (`cellToZoneId` / `zoneIdToCell`, `cellToZoneURI` / `zoneURIToCell`), DGGRS definition [docs/ogc/trihex-dggrs.json](docs/ogc/trihex-dggrs.json), and Topic 21 checklist [docs/ogc/conformance.md](docs/ogc/conformance.md).
- **`trihex/ogc`** — zero-dependency Node-only (`node:http`) OGC API - DGGS reference server (`createOgcServer`).
- **`trihex/bridges`** — optional-peer (`h3-js ^4`, `s2js`) approximate converters (`resolutionMatch`, `h3ToTriHex`, `triHexToH3`, `s2ToTriHex`, `triHexToS2`).

## Space-Time (4D) Indexing

`TriHexId` keeps all 63 usable bits purely spatial. Time is indexed separately across three schemes (`composite`, `int128`, and tagged `packed64` with bits 61–62 = `11` for res ≤ 11), plus lossless trajectory compression and live route corridors. See [docs/integrations/spacetime.md](docs/integrations/spacetime.md).

## Visualization & Vector Tiles

Add-on workspace packages keep `trihex` at zero runtime dependencies:

- **`@trihex/deckgl`** (`packages/deckgl/`) — binary-attribute `TriHexLayer` (flat typed arrays, antimeridian unwrapping, O(1) LRU cache, optional Web Worker `@trihex/deckgl/worker`).
- **`@trihex/tiles`** (`packages/tiles/`) — `trihex-tiles serve` dynamic MVT server (`/tilejson.json`, `/{z}/{x}/{y}.mvt`) and `trihex-tiles export` GeoJSONL generator with `tippecanoe` `.pmtiles` recipe.
- **`apps/playground/`** — interactive MapLibre GL (3D Globe + 2D Mercator) + `@trihex/deckgl` explorer deployed to GitHub Pages via `.github/workflows/pages.yml`.

## Conformance Vectors

`conformance/` contains deterministic, sha256-verified golden test vectors (`latLngToCell`, geometry, hierarchy, neighbors, Voronoi duals, grid distance, area, and perimeter) used as the normative reference for SQL ports, GPU shaders, and future language implementations. See [conformance/README.md](conformance/README.md).

```bash
npm test                  # verifies the JS core against conformance/vectors/*.jsonl
npm run conformance:generate
```

## Specification, Benchmarks & Compatibility

- **[SPECIFICATION.md](SPECIFICATION.md)** (v2.0.0): mathematical specification, projection & seam tie-breaking, formal proofs (Euler/12 pentagons, 1:4 density, `packed64` disjointness), and empirical primal/dual area distortion tables ([docs/spec/distortion.json](docs/spec/distortion.json)).
- **[docs/benchmarks.md](docs/benchmarks.md)**: reproducible head-to-head comparison of TriHex vs H3 (`h3-js`) and S2 (`s2js`) on area-matched global workloads (`npm run benchmark:comparative`).
- **[docs/compatibility.md](docs/compatibility.md)**: entry points, optional peer dependencies, `@trihex/*` workspace packages, and Node.js runtime support matrix.

---

## License

MIT © Deebezt Technologies

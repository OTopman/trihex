# Changelog

All notable changes to the **TriHex** Discrete Global Grid System (DGGS) and spatial indexing engine will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

---

## [1.1.0] - 2026-12-29

### Added
- **Formal Specification v2, Comparative Benchmarks & Hot-Path Performance (Track 6)**:
  - Upgraded `SPECIFICATION.md` to v2.0.0 with complete radial gnomonic projection & deterministic seam tie-breaking (`minBary >= -1e-9`), formal proofs (Euler / 12 pentagons, 1:4 B-Tree interval density, `packed64` disjointness), empirical primal/dual area distortion tables, PostgreSQL `glibc` vs V8 1-ULP midpoint note, and §10 packaging model.
  - `scripts/distortion.ts` (`npm run spec:distortion`) generating `docs/spec/distortion.json` (primal res 0–12, dual res 0–10 incl. pentagon/hexagon area ratios), validated by `test/spec-distortion.test.ts`.
  - `benchmarks/comparative/run.ts` (`npm run benchmark:comparative`) and `docs/benchmarks.md` — 5-round interleaved head-to-head comparison of TriHex vs H3 (`h3-js 4.5.0`) and S2 (`s2js 1.44.0`) at the area-matched district tier (`benchmarks/comparative/latest.json`).
  - `docs/compatibility.md` — full entry-point, optional peer, `@trihex/*` workspace package, and Node.js runtime support matrix.
  - Added `dualCellToLatLng(id)` and zero-allocation typed-array batch APIs `latLngsToCells(Float64Array, res)` and `cellsToLatLngs(BigInt64Array | TriHexId[])` with full validation.
  - Fixed `cellToLatLng(dualCellId)` so dual Voronoi cell IDs decode to their true vertex center instead of being unpacked as primal Morton codes.
  - Zero-compromise hot-path optimizations (preserving all 63-bit padding-bit security checks, DoS bounds, and conformance vectors): 32-bit SMI `(hi, lo)` validation & Morton loops, precomputed 20-face icosahedron tables with exact face-cone culling (`min dot = 0.79465`), O(1) enclosing triangle in `latLngToDualCell`, direct 3D interior circumcenter computation in `getHexDualBoundary` (also halving res-12 circumcenter equidistance error from `15.4 µm` to `7.8 µm`), same-face integer lattice walks for `hexRing` and `cellDisk`, provably exact O(1) same-face `gridDistance`, and native `Set<bigint>` / `Map<bigint>` BFS fallbacks (`test/perf-optimizations.test.ts`).
- **OGC DGGS Compliance & H3/S2 Bridges (Track 5)**:
  - `src/predicates.ts`: exact integer-only hierarchical predicates (`cellEquals`, `cellContains`, `cellWithin`, `cellIntersects`, `cellTouches`, `cellDisjoint`) and compacted mixed-resolution set predicates (`cellSetsIntersect`, `cellSetContainsCell`, `cellSetContains`).
  - `src/zone-id.ts` & `docs/ogc/`: textual zone IDs (`T-{face}-{res}-{mortonHex}` / `H-{face}-{res}-{I}-{J}`), proposed `urn:ogc:dggrs:trihex:` URIs, `trihex-dggrs.json`, and Topic 21 conformance checklist.
  - `trihex/ogc` (`src/ogc/index.ts`): zero-dependency Node-only (`"node"` export condition) OGC API - DGGS reference server (`createOgcServer`).
  - `trihex/bridges` (`src/bridges/index.ts`): optional-peer (`h3-js ^4`, `s2js`) approximate converters (`resolutionMatch`, `h3ToTriHex`, `triHexToH3`, `s2ToTriHex`, `triHexToS2`).
- **Space-Time (4D) Indexing (Track 4)**:
  - `src/spacetime.ts`: `timeBucket` / `bucketStartMs` (8 granularities), 3 explicit schemes (`composite`, `int128`, and tagged 63-bit `packed64` with bits 61–62 = `11` for primal res ≤ 11 and optional `epochOffsetMs`), `spaceTimeRange`, and `formatSpaceTimeRedisKey` (matching `src/dispatch.ts` hash-tag format). `TriHexId` stays strictly spatial.
  - `src/trajectory.ts`: lossless binary codec (`encodeTrajectory`, `compressRuns`, `decodeTrajectory`) combining RLE dwell times, bit-packed neighbor chain codes (2 bits primal / 3 bits dual + escape codes for signal gaps), and LEB128 varint timestamp deltas.
  - `src/corridor.ts`: `routeCorridor`, `checkCorridorStatus` (`ON_ROUTE` | `OFF_ROUTE` | `EARLY` | `LATE`), and `isInCorridor` with geodesic ETA interpolation and `bufferK` ring expansion.
  - Added integration guide `docs/integrations/spacetime.md` and `test/trihex-spacetime.test.ts`.
- **Visualization & GPU Tooling (Track 3)**:
  - **`@trihex/deckgl` (`packages/deckgl/`)**: binary-attribute `TriHexLayer` (`SolidPolygonLayer` with flat `Float64Array`/`Uint32Array` buffers, zero GeoJSON allocation), antimeridian-safe longitude unwrapping, O(1) `BoundaryLRUCache`, and optional Web Worker entry point (`@trihex/deckgl/worker`).
  - **`@trihex/tiles` (`packages/tiles/`)**: `trihex-tiles` CLI with dynamic MVT server (`node:http` + `geojson-vt` + `vt-pbf` + TileJSON 3.0.0), zoom-to-resolution helper (`resolutionForZoom`), and static GeoJSONL exporter with `tippecanoe` `.pmtiles` command.
  - **`apps/playground/`**: private Vite + plain TypeScript + MapLibre GL (native Globe & Mercator) + `@trihex/deckgl` interactive explorer with 5 panels (Grid Explorer, 12-Pentagon Singularities Tour, Polyfill & Dissolve, Routing, and CSV Spatial Analytics), deployed live to GitHub Pages via `.github/workflows/pages.yml`.
- **Spatial Analytics & Graph Algorithms (Track 2)**:
  - `connectedComponents` (union-find with path compression + rank, deterministic sorting by ID or size).
  - `latticeDBSCAN` (k-disk neighborhood clustering with per-cell weight aggregation, no $O(N^2)$ distance matrix).
  - `smoothCellValues` (`gaussian`, `uniform`, and `idw` kernels with mass-conserving normalization, including around degree-5 pentagons, and optional meter-scaled sigma).
  - `cellsToConvexHull` (gnomonic tangent-plane projection + 2D monotone chain returning CCW RFC 7946 `Polygon` for sub-hemispherical sets).
  - `rasterToCells` and `zonalStats` against a dependency-free synchronous `RasterSource` interface (pixel-to-cell aggregation + cell-center fallback + `maxPixels` DoS guard).
  - Optional-peer `trihex/raster` entry point (`fromGeoTIFF`, `fromCOG`) using optional peer dependency `geotiff` (`^2.0.0`); core `dependencies` remains empty (`{}`).
- **Database & SQL Ecosystem (Track 1)**:
  - **PostgreSQL (`sql/postgres/`)**: pure SQL Layer A (accessors, validation, parent, dense `int8range` bounds, hex strings), PL/pgSQL Layer B (`latLngToCell`, `cellToLatLng`, `cellToBoundary`, `getCellNeighbors`, `cellDisk`, `cellArea`, `cellPerimeter` with constants generated from `src/constants.ts`), optional PostGIS wrappers (`trihex_postgis.sql`), extension files (`trihex.control`, `trihex--1.0.0.sql`), `docker-compose.postgres.yml`, and live conformance tests (`npm run test:integration:postgres`).
  - **BigQuery & Snowflake (`sql/cloud/`)**: build-time IIFE JS UDF bundle (`trihex.udf.js`) with hex-string wrappers, BigQuery & Snowflake DDL scripts, and sandboxed V8 VM conformance test.
  - **DuckDB & ClickHouse (`sql/duckdb/`, `sql/clickhouse/`)**: Layer A SQL macros/UDFs, zero-dependency ClickHouse executable UDF (`trihex-udf.mjs`) + XML manifest (tested against golden vectors), and DuckDB Node-API recipe.
  - **Apache Arrow & GeoParquet (`packages/arrow/`, `@trihex/arrow`)**: activates npm workspaces for the first scoped package, defining the `trihex.cell` extension type, zero-copy `BigInt64Array` buffer helpers, IPC round-trip tests, and GeoParquet metadata convention.
  - Integration guides under `docs/integrations/` (`postgresql.md`, `cloud-sql.md`, `duckdb.md`, `clickhouse.md`, `arrow-geoparquet.md`).
- **Bounds, Centroids & Typed-Array Helpers (`src/bounds.ts`)**:
  - `cellToBBox` and `cellsToBBox` producing RFC 7946 §5.2 `[minLng, minLat, maxLng, maxLat]` boxes with great-circle arc latitude bulge, antimeridian wrapping (`minLng > maxLng`), and pole containment (`[-180, 180]`).
  - `cellsToCentroid` computing the area-weighted (or custom-weighted) 3D unit-sphere centroid.
  - `bboxToCells` covering normal and antimeridian-wrapping bounding boxes with densified parallels.
  - `cellsToBigInt64Array` and `bigInt64ArrayToCells` for validated conversion to/from `BigInt64Array`.
- **Golden Conformance Vectors (`conformance/`)**:
  - Deterministic seeded generator (`npm run conformance:generate`) producing 7 JSONL vector suites verified by `conformance/manifest.json` sha256 checksums and `test/conformance.test.ts`.
  - Normative tolerances documented in `conformance/README.md`.
- **Distribution Integrity & Smoke Testing**:
  - `test/distribution/exports.test.ts` (`npm run test:dist`) checking exports map consistency, CJS/ESM parity, shared module singletons, dependency isolation, and empty `dependencies`.
  - `scripts/pack-smoke.cjs` (`npm run test:pack`) verifying packed tarball contents and running CJS/ESM consumer checks with a dependency-free tar reader (Node >= 18).
- **CI Runtime Compatibility Matrix**:
  - Tests, lint, format checks, and distribution checks now run on Node 22.x and 24.x (matching Vitest and ESLint requirements).
  - Separate `runtime-compat` job verifies the packed tarball on Node 18.x and 20.x.

### Fixed
- **Stale ESM Build & Overwritten CJS Output**: Replaced the inline `build` command with `scripts/build.cjs` + `scripts/entry-points.cjs`, cleaning `dist/` before each build so `dist/esm/` includes all Phase 1–3 APIs and `dist/` CJS matches its `.d.ts` layout.
- **Duplicate `defaultTopologyRegistry` Across Entry Points**: Enabled esbuild ESM code splitting and kept CJS per-module `tsc` output so `trihex` and `trihex/dispatch` share a single `defaultTopologyRegistry` instance.
- **CI Tooling Version Mismatch**: Updated `.github/workflows/ci.yml` and `.github/workflows/release.yml` to run tooling on Node 22/24 while keeping runtime compatibility verified on Node 18/20.

### Changed
- Optimized `getHexNeighbors` in `src/hex-dual.ts` with a fast path that skips spherical circumcenter computation and cyclic boundary ordering, preserving identical neighbor IDs and order.
- `dist/` is now listed in `.gitignore` and built in CI and at release instead of being committed.
- Extracted shared internal spherical-geometry helpers from `src/spatial-union.ts` into `src/spherical.ts` (not publicly re-exported).

### Removed
- Retired legacy `visualizer/` static viewer (and its esbuild step in `scripts/build.cjs`) after verifying `apps/playground/` live on GitHub Pages.

---

## [1.0.0] - 2026-09-19

### Added

#### Core DGGS & Discrete Global Index
- **1:4 Hierarchical Triangular Quadtree**: Hierarchical subdivision on a regular spherical icosahedron (20 triangular faces).
- **Canonical 64-Bit BigInt Cell Encoding**:
  - Bit 63: Mode flag (`0` for primal triangular, `1` for dual hexagonal).
  - Bits 58–62: Face index ($0..19$).
  - Bits 54–57: Resolution level ($0..15$).
  - Bits 22–53: Morton / Z-order interleaved spatial coordinates ($(I, J)$).
  - Bits 0–21: Reserved padding bits.
- **Bijective Coordinates**: Exact forward/inverse spherical gnomonic projection between $(Lat, Lng)$ and discrete cell IDs.
- **1D Database B-Tree Range Search**: `cellToChildrenRange` computing dense `[minChild, maxChild]` intervals for SQL `BETWEEN` queries with 100% density and zero false-positive leakage.
- **Hierarchical Navigation**: `cellToParent` (bit-shift bitmasking in $<0.5\,\mu\text{s}$), `cellToChildren`, and `compactCells`.
- **Zero Runtime Dependencies**: `@trihex/core` maintains an empty `dependencies: {}` footprint.

#### Genuine Spherical Voronoi Dual (Hexagonal Mesh)
- **Spherical Voronoi Constructor (`getHexDual`)**: Exact spherical circumcenters forming the vertices of the hexagonal dual cells.
- **Euler Characteristic Verification**: Strictly satisfies $V = 10 \cdot 4^R + 2$ dual cells across the sphere (e.g. 42 cells at $R=1$), comprising exactly 12 pentagonal singularities and $(10 \cdot 4^R - 10)$ regular hexagons.
- **Hexagonal Ring Expansion (`hexRing`)**: Concentric $k$-ring BFS traversal for hexagonal neighborhoods ($1 + 3k(k+1)$ cells).
- **RFC 7946 GeoJSON Export (`hexDualToGeoJson`)**: Standard polygon export with closed coordinate rings.

#### Advanced Spatial Analytics Primitives
- **Canonical 63-Bit Directed Edges**:
  - BigInt representation encoding origin cell ID, 3-bit neighbor index ($0..5$), and directed edge indicator bit.
  - Full API: `getDirectedEdge`, `getDirectedEdgeOrigin`, `getDirectedEdgeDestination`, `getDirectedEdgeBoundary`, `isDirectedEdge`, and `validateDirectedEdge`.
- **Hierarchical Quadtree Polyfill (`polygonToCellsHierarchical`)**:
  - Accelerated polygon rasterization via top-down parent containment tests, pruning interior boundary checks.
- **Bottom-Up Quad Compaction (`polygonToCompactedCells`)**:
  - Automatically collapses complete sets of 4 sibling cells into their common parent.

#### Distributed Mobility & Ride Dispatch
- **Two-Tier Ride Dispatch Pipeline (`TwoTierDispatchPipeline`)**:
  - Tier 1: Low-latency geodesic spatial culling via triangular disks (`cellDisk`).
  - Tier 2: Turn-by-turn routing with physical barrier detour penalties (e.g., bridge vs. water crossings).
- **Atomic Lua Driver Migration (`MIGRATE_DRIVER_LUA`)**:
  - Single atomic Redis operation to update cell membership, driver state, and purge previous cell references, eliminating ghost drivers.
  - Monotonic sequence numbers protecting against delayed, out-of-order UDP/GPS packets.
- **Macro-Shard Geographic Hashing (`getSpatialShard`)**:
  - Derives Resolution 4 partition keys (`{city:shard}`) to distribute hot cells evenly across Redis Cluster slots.

#### Interactive Web Visualizer (3D Globe + 2D Street Map + Split View)
- **WebGL 3D Globe (Three.js)**:
  - Interactive spherical icosahedron with glowing cyan cells, ruby singularities, and atmospheric glow.
  - OrbitControls with geodesic mouse raycasting and click-to-inspect telemetry.
- **2D Street Map (Leaflet)**:
  - High-performance street cartography with zoom-adaptive Level-of-Detail (**Auto-LOD**) from $R=1$ to $R=11$.
  - Viewport-adaptive regular grid sampling with 1-ring neighbor expansions, guaranteeing 15–80 crisp, glowing cells at any zoom level.
- **Synchronized Split View**:
  - Side-by-side display of 3D spherical geodesic and 2D Mercator street map with bi-directional camera synchronization.
- **Floating Glass Map Toolbar (`#map-toolbar`)**:
  - Basemap switcher: Carto Dark Matter, Esri Satellite Hybrid, Voyager Streets, and Midnight Minimal.
  - Auto-LOD status pill, Centroid markers, and Simulated Fleet Heatmap overlay.
  - Quick Geocoder search for global hubs (Tokyo, London, SF, Lagos, Paris, Dubai, etc.) and arbitrary `lat, lng` coordinates with smooth camera `flyTo`.
  - GPS Locate Me button.
- **Collapsible HUD Panels & Floating Mini-Docks**:
  - Slide panels off-screen with one click (`#btn-collapse-left`, `#btn-collapse-right`, `#btn-toggle-hud`), freeing 100% of the canvas.
  - Accessible floating mini-docks (`⚙ Controls`, `📋 Inspector`).
- **Floating Cursor Hover Tooltip (`#cell-hover-tooltip`)**:
  - Tracks mouse to display cell type (`HEX DUAL`, `PRIMAL TRI`, `PENTAGON DUAL`), resolution, BigInt ID, and coordinates.

#### Production Streaming Fleet Dispatch Reference Architecture
- Located in [`examples/streaming-fleet-dispatch`](examples/streaming-fleet-dispatch):
  - Autonomous fleet telemetry simulator generating realistic urban vehicle trajectories with heading, speed, and network jitter.
  - Streaming ingestion worker processing Kafka/Redpanda events into Redis Cluster with atomic Lua scripts.
  - Two-tier ride-dispatch Express API with resilient fallback routing.
  - Complete `docker-compose.yml` and Kubernetes (`k8s/`) deployment manifests with HPA.

#### Build, Packaging & CI/CD
- **Dual CJS & ESM Distribution**:
  - Modern conditional exports in `package.json` for `.` and `./dispatch`.
  - Native ESM bundles in `dist/esm/` and CJS in `dist/`.
- **Automated CI/CD Release Workflows**:
  - [`.github/workflows/ci.yml`](.github/workflows/ci.yml): Matrix verification across Node.js 18.x and 20.x, running all 10 test suites and benchmarks.
  - [`.github/workflows/release.yml`](.github/workflows/release.yml): Automated packaging, testing, and npm publication with provenance on `v*` tags.
  - [`.github/workflows/tag-version.yml`](.github/workflows/tag-version.yml): Automatic SemVer git tag generation from `package.json` without overwriting existing tags.

### Security & Reliability Fixes
- **F-01**: Strict validation and rejection of non-zero reserved padding bits (bits 48..62) in cell IDs.
- **F-02**: Denial-of-Service bounds enforcement on `cellDisk` and `hexRing` radius ($k \le 50$) and coordinate bounds ($[-90, 90]$ lat, $[-180, 180]$ lng).
- **F-03**: PostgreSQL compatibility ensuring signed 64-bit integer sign bit is never inverted.
- **F-04**: Antimeridian ($\pm 180^\circ$) bounding-box wrap-around rasterization without planetary leakage.

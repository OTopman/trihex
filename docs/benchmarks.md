# TriHex Comparative Benchmarks

Head-to-head comparison of **TriHex** (primal triangles & dual Voronoi cells) against **Uber H3** (`h3-js`) and **Google S2** (`s2js`) on identical, seeded, area-matched global workloads.

Raw machine-readable results are committed in [benchmarks/comparative/latest.json](../benchmarks/comparative/latest.json) and can be regenerated with:

```bash
node --expose-gc ./node_modules/.bin/ts-node -T benchmarks/comparative/run.ts
# or
npm run benchmark:comparative
```

---

## Environment & Runtime Disclosure

| Property | Value |
| :-- | :-- |
| **Date** | 2026-12-21 |
| **Node.js** | `v22.22.3` (`--expose-gc` enabled) |
| **Platform** | `darwin x64` |
| **CPU** | `Intel(R) Core(TM) i7-8569U CPU @ 2.80GHz` (8 logical cores) |
| **Memory** | 16 GB |
| **H3 library** | `h3-js` `4.5.0` (C compiled to WebAssembly) |
| **S2 library** | `s2js` `1.44.0` (pure TypeScript/JS) |
| **TriHex** | Pure TypeScript/JS, zero runtime dependencies (`dependencies: {}`) |

Single-threaded, synchronous execution in one Node.js process. Results are hardware- and runtime-dependent; treat small differences (< 20–30%) as ties given laptop thermal and GC variance (round-to-round spread is disclosed in `latest.json`).

---

## Methodology

- **Area-matched district tier:** Anchor resolution is **H3 res 7** (~5.26 km² mean area). Matching levels minimize $|\ln(\text{area}_X / \text{area}_{\text{H3}})|$ via `resolutionMatch`:

| System | Matched Resolution | Measured Mean Area (km², n = 2,000) |
| :-- | :-- | --: |
| **H3** | res 7 | 5.2605 |
| **S2** | level 12 | 5.1938 |
| **TriHex primal** | res 11 | 6.1749 |
| **TriHex dual** | res 12 | 3.0875 |

> **Resolution-ratio note:** TriHex uses a 1:4 aperture whereas H3 uses a 1:7 aperture, so TriHex primal res 11 (+17%) and dual res 12 (−41%) bracket H3 res 7 rather than matching it identically.

- **Point distribution:** 10,000 global coordinates sampled uniformly on the unit sphere (`lat = asin(2u - 1)`) using deterministic `mulberry32` seed `0xb34c4` (no pole oversampling).
- **Interleaved rounds:** 5 rounds (3 for polyfill and 10k batch) with rotated execution order per round, 300 warmup iterations, forced `global.gc()` between benchmarks, and `process.hrtime.bigint()` per-iteration timings reporting median `ops/s` and median `p50 / p95 / p99` µs.
- **Polyfill region:** 0.2° × 0.2° box over Lagos (`[6.42, 3.32]` to `[6.62, 3.52]`), 200 iterations.
- **Area distortion:** 2,000 seeded global cells per system using each library's native spherical area function.

---

## Workload Results

### Encode (`latLngToCell`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex primal (res 11) | JS/TS | 2,058,183 | 0.39 | 0.47 | 0.65 |
| TriHex dual (res 12) | JS/TS | 1,821,845 | 0.45 | 0.55 | 0.74 |
| S2 (level 12) | JS/TS | 956,245 | 0.81 | 1.36 | 1.54 |
| H3 (res 7) | C/WASM | 646,780 | 1.34 | 1.93 | 2.23 |

### Decode (`cellToLatLng` / `dualCellToLatLng`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex dual `dualCellToLatLng` | JS/TS | 2,256,830 | 0.32 | 0.37 | 0.49 |
| TriHex primal `cellToLatLng` | JS/TS | 1,827,610 | 0.39 | 0.47 | 0.72 |
| H3 `cellToLatLng` | C/WASM | 1,082,341 | 0.80 | 1.03 | 1.33 |
| S2 `cellid.latLng` | JS/TS | 483,182 | 1.16 | 1.57 | 3.70 |

### 1-Ring Neighbors

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex dual `getHexNeighbors` (6/5) | JS/TS | 852,868 | 1.03 | 1.14 | 1.45 |
| TriHex primal `getCellNeighbors` (3) | JS/TS | 821,914 | 1.03 | 1.14 | 1.46 |
| H3 `gridDisk(k=1)` (7, incl. self) | C/WASM | 317,329 | 2.94 | 3.52 | 9.56 |
| S2 `edgeNeighbors` (4) | JS/TS | 144,823 | 5.45 | 8.76 | 20.95 |

### k-Ring Expansion (`k = 3` and `k = 5`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex dual `hexRing(k=3)` (37c) | JS/TS | 497,022 | 1.70 | 2.01 | 2.52 |
| TriHex primal `cellDisk(k=3)` (19c) | JS/TS | 369,202 | 2.47 | 2.71 | 4.73 |
| H3 `gridDisk(k=3)` (37c) | C/WASM | 82,040 | 11.76 | 13.92 | 24.76 |
| TriHex dual `hexRing(k=5)` (91c) | JS/TS | 249,287 | 3.46 | 4.14 | 9.10 |
| TriHex primal `cellDisk(k=5)` (46c) | JS/TS | 171,905 | 5.21 | 5.71 | 18.76 |
| H3 `gridDisk(k=5)` (91c) | C/WASM | 36,068 | 26.84 | 31.02 | 41.19 |

### Grid Distance (`d ≈ 3`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex primal `gridDistance` | JS/TS | 617,673 | 1.16 | 1.33 | 5.23 |
| H3 `gridDistance` | C/WASM | 312,693 | 2.40 | 2.77 | 7.58 |

*(Note: `gridDistance` benefits from TriHex's provably exact O(1) same-face integer path; cross-face long-distance pairs fall back to bidirectional `Map<bigint, number>` BFS, where H3's local IJ coordinates remain faster.)*

### Hierarchy (`parent` & `children`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| S2 `cellid.parent (Δ1)` | JS/TS | 4,496,894 | 0.13 | 0.14 | 0.19 |
| TriHex `cellToParent (Δ1)` | JS/TS | 3,419,253 | 0.19 | 0.24 | 0.41 |
| H3 `cellToParent (Δ1)` | C/WASM | 1,282,570 | 0.64 | 0.77 | 0.90 |
| TriHex `cellToChildrenRange (O(1))` | JS/TS | 3,090,301 | 0.23 | 0.29 | 0.51 |
| S2 `cellid.children (4)` | JS/TS | 2,936,104 | 0.24 | 0.29 | 0.35 |
| TriHex `cellToChildren (4)` | JS/TS | 2,396,029 | 0.30 | 0.41 | 0.60 |
| H3 `cellToChildren (7)` | C/WASM | 286,864 | 3.25 | 3.94 | 4.41 |

### Cell Boundary (`cellToBoundary` / `getHexDualBoundary`)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex primal `cellToBoundary` (3v) | JS/TS | 1,331,566 | 0.60 | 0.77 | 0.98 |
| TriHex dual `getHexDualBoundary` (5–6v) | JS/TS | 583,521 | 1.43 | 1.71 | 2.27 |
| H3 `cellToBoundary` (5–6v) | C/WASM | 437,914 | 2.15 | 2.40 | 2.74 |
| S2 `Cell.vertex(0..3)` (4v) | JS/TS | 366,165 | 1.86 | 4.65 | 8.02 |

### Polygon Polyfill (`polygonToCells`, 0.2° × 0.2° Lagos box)

| Implementation | Runtime | Throughput (ops/s) | p50 (µs) | p95 (µs) | p99 (µs) |
| :-- | :-- | --: | --: | --: | --: |
| TriHex `polygonToCells` (res 11) | JS/TS | 4,306 | 186.72 | 321.88 | 575.57 |
| H3 `polygonToCells` (res 7) | C/WASM | 1,070 | 701.78 | 1,036.02 | 5,613.81 |

### Batch 10,000-Point ETL (`latLngsToCells` & `cellsToLatLngs`)

| Implementation | Runtime | p50 (ms / 10k pts) | Effective Rate |
| :-- | :-- | --: | --: |
| TriHex `latLngsToCells` (10k, res 11) | JS/TS | 3.51 ms | ~2.67M pts/s |
| S2 loop `fromLatLng+parent` (10k, lvl 12) | JS/TS | 6.15 ms | ~1.58M pts/s |
| H3 loop `latLngToCell` (10k, res 7) | C/WASM | 14.71 ms | ~0.65M pts/s |
| TriHex `cellsToLatLngs` (10k, res 11) | JS/TS | 3.35 ms | ~2.76M pts/s |
| H3 loop `cellToLatLng` (10k, res 7) | C/WASM | 7.97 ms | ~1.20M pts/s |
| S2 loop `cellid.latLng` (10k, lvl 12) | JS/TS | 10.45 ms | ~0.92M pts/s |

---

## Area Distortion (Matched District Tier, n = 2,000)

| System | Resolution | Min (km²) | Max (km²) | Mean (km²) | Max/Min Ratio | CV (%) |
| :-- | :-- | --: | --: | --: | --: | --: |
| TriHex primal | res 11 | 3.7586 | 7.3363 | 6.1749 | 1.952 | 12.53% |
| TriHex dual | res 12 | 1.8798 | 3.6682 | 3.0875 | 1.951 | 12.53% |
| H3 | res 7 | 3.1665 | 6.2244 | 5.2605 | 1.966 | 12.35% |
| S2 | level 12 | 3.1479 | 6.3769 | 5.1938 | 2.026 | 14.44% |

Full per-resolution TriHex distortion tables (primal res 0–12, dual res 0–10, including pentagon-to-hexagon area ratio) are generated by `npm run spec:distortion` into [docs/spec/distortion.json](spec/distortion.json) and published in [SPECIFICATION.md](../SPECIFICATION.md).

---

## Objective Assessment

### Where TriHex Excels
- **JavaScript / Node.js throughput:** Zero-allocation scalar 3D projection with exact icosahedron face-cone culling (`min dot = 0.79465`), 32-bit SMI Morton arithmetic, and same-face integer lattice walks let pure-JS TriHex beat `h3-js` (which pays JS↔WASM boundary marshalling per call) and `s2js` across encode, decode, 1-ring neighbors, `k`-rings (`k=1..5`), boundaries, polyfill, and 10k-point typed-array batch ETL.
- **Area uniformity:** Radial gnomonic icosahedral projection keeps TriHex's max/min area ratio (`1.95`) and CV (`12.53%`) essentially tied with H3 (`1.97`, `12.35%`) and tighter than S2 (`2.03`, `14.44%`).
- **Exact 1D SQL B-Tree containment:** Strict 1:4 nesting lets TriHex answer hierarchy range queries with a single `BETWEEN` scan (`cellToChildrenRange`) and zero false positives, using signed-safe 63-bit `BIGINT` IDs.

### Where Competitors Still Lead (Honest Trade-offs)
- **Hierarchy micro-ops vs S2:** `s2.cellid.parent` (`0.13 µs`) and `children` (`0.24 µs`) remain ~1.2–1.4× faster than TriHex (`0.19 µs` / `0.30 µs`) because TriHex enforces strict 63-bit sign-guard and reserved/padding-bit validation on every call.
- **Cross-face `gridDistance`:** TriHex's O(1) path covers same-face interior pairs; pairs crossing an icosahedron face seam or pentagon fall back to bidirectional `Map<bigint, number>` BFS, where H3's local IJ coordinate math stays faster at large distances.
- **Tiny-polygon coverage tightness:** On small regions (e.g., 0.05° boxes), TriHex's triangle polyfill is faster than H3 but has slightly higher area over-coverage because of triangle aspect ratio and larger res-11 cell area relative to H3 res 7.
- **Flat 2D grids (Web Mercator tiles, Geohash, Plus Codes):** Non-spherical flat grids skip 3D trigonometry entirely and remain faster on raw scalar encode/bbox (`~0.18–0.25 µs`), at the cost of severe polar area distortion (`40–132×` global max/min vs TriHex's `1.95×`).
- **Native C/Rust runtimes:** `h3-js` runs H3 via WebAssembly in Node.js; in native C/Rust/Python servers without WASM bridge overhead, native C H3 will be faster than pure JS on bulk loops until a native/WASM TriHex core is built.

# TriHex Ecosystem Compatibility Matrix

`trihex` keeps an **empty `dependencies` field (`{}`)** across all releases. Optional integrations live behind subpath entry points (with optional peer dependencies) or separate `@trihex/*` workspace packages.

## `trihex` Entry Points

| Entry Point | Runtime | Third-Party Peer | Notes |
| :-- | :-- | :-- | :-- |
| `trihex` (`.`) | Node ≥ 18, Browser, Edge | none | Core DGGS, bounds, analytics, space-time, predicates, zone IDs |
| `trihex/dispatch` | Node ≥ 18, Browser, Edge | none | Mobility dispatch engine & Redis Lua helpers (shares `defaultTopologyRegistry` with `.`) |
| `trihex/raster` | Node ≥ 18, Browser | `geotiff ^2.0.0` (optional) | GeoTIFF / COG loader returning synchronous `RasterSource` |
| `trihex/ogc` | **Node ≥ 18 only** (`"node"` export) | none (`node:http`) | OGC API - DGGS reference HTTP server |
| `trihex/bridges` | Node ≥ 18, Browser | `h3-js ^4.0.0`, `s2js >=1.0.0` (optional) | Approximate H3/S2 converters (`resolutionMatch` needs no peer) |
| `trihex/sql/*` | SQL engines | none | Static assets: PostgreSQL, PostGIS, BigQuery/Snowflake JS UDF bundle, DuckDB, ClickHouse |

## Separate Workspace Packages (`@trihex/*`)

| Package | Version | Peer Dependencies | Internal Dependencies |
| :-- | :-- | :-- | :-- |
| `@trihex/arrow` | `0.1.0` | `trihex ^1.0.0`, `apache-arrow >=15 <22` | none |
| `@trihex/deckgl` | `0.1.0` | `trihex ^1.0.0`, `@deck.gl/core ^9`, `@deck.gl/layers ^9` | none |
| `@trihex/tiles` | `0.1.0` | `trihex ^1.0.0` | `geojson-vt`, `vt-pbf` |
| `@trihex/playground` | private | — | Vite + MapLibre GL + `@deck.gl/mapbox` |

## Node.js Runtime Support
- **Library runtime:** Node.js `>= 18` (verified via `scripts/pack-smoke.cjs` on Node 18.x and 20.x in CI).
- **Development tooling (Vitest, ESLint):** Node.js `22.x` and `24.x`.

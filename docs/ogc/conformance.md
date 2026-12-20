# OGC Topic 21 (OGC 20-040r3) & OGC API - DGGS Conformance Checklist

Mapping of core **OGC Abstract Specification Topic 21 (DGGS v2.0)** and **OGC API - DGGS** requirements to TriHex APIs and test suites.

| Requirement | Status | TriHex Implementation | Verification |
| :-- | :-- | :-- | :-- |
| Base polyhedron covering the full globe with zero gaps/overlaps | ✅ Supported | Regular icosahedron (`src/constants.ts`, 20 faces) | `test/trihex-audit-proofs.test.ts` |
| Unique global zone identifiers | ✅ Supported | 63-bit signed-safe `TriHexId` + `cellToZoneId` / `cellToZoneURI` | `test/trihex-predicates.test.ts` |
| Deterministic refinement hierarchy across levels 0–15 | ✅ Supported (primal) / ⚠️ Fixed-level (dual) | Exact 1:4 triangular quadtree (`cellToParent`, `cellToChildren`, `cellToChildrenRange`) | `test/conformance.test.ts` |
| Congruent containment (parent exactly equals union of children) | ✅ Supported (primal) | Exact 1:4 subdivision + Van Oosterom area conservation | `test/trihex-phase3.test.ts` |
| Quantization (lat/lng ↔ zone) | ✅ Supported | `latLngToCell`, `cellToLatLng`, `latLngToDualCell`, `getHexDual` | `test/conformance.test.ts` |
| Zone boundary geometry | ✅ Supported | `cellToBoundary`, `getHexDualBoundary`, `cellToGeoJSON`, `hexDualToGeoJSON`, `cellsToMultiPolygon` | `test/conformance.test.ts`, `test/trihex-phase3.test.ts` |
| Topological neighborhood & distance | ✅ Supported | `getCellNeighbors`, `getHexNeighbors`, `cellDisk`, `hexRing`, `gridDistance`, `gridPath` | `test/trihex-phase1.test.ts`, `test/trihex-dual.test.ts` |
| Topological predicates (`equals`, `contains`, `within`, `intersects`, `touches`, `disjoint`) | ✅ Supported | `src/predicates.ts` (integer-only exact for primal cells) | `test/trihex-predicates.test.ts` |
| OGC API - DGGS reference HTTP endpoints | ✅ Reference | `trihex/ogc` (`createOgcServer`) | `test/ogc-api.test.ts` |
| Official OGC URN registry entry | ⏳ Proposed | `urn:ogc:dggrs:trihex:` is a proposal, not yet registered | — |
| Equal-area projection | ⚠️ Low-distortion (gnomonic) | Radial gnomonic projection (documented in `SPECIFICATION.md`; Track 6 adds distortion tables) | Planned Track 6 |

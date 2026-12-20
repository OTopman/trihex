# @trihex/deckgl

High-performance [deck.gl](https://deck.gl) layer for [TriHex](../../README.md) 63-bit primal triangles and dual Voronoi hexagons/pentagons.

- Zero GeoJSON allocation: packs boundaries into flat `Float64Array` / `Uint32Array` buffers for `SolidPolygonLayer`.
- Antimeridian-safe longitude unwrapping per cell.
- Built-in O(1) `BoundaryLRUCache`.
- Optional Web Worker entry point (`@trihex/deckgl/worker`) with zero-copy `ArrayBuffer` transfers.

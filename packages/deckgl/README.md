# @trihex/deckgl

High-performance [deck.gl](https://deck.gl) layer for [TriHex](https://github.com/OTopman/trihex#readme) 63-bit primal triangles and dual Voronoi hexagons/pentagons.

- Zero GeoJSON allocation: packs boundaries into flat `Float64Array` / `Uint32Array` buffers for `SolidPolygonLayer`.
- Antimeridian-safe longitude unwrapping per cell.
- Built-in O(1) `BoundaryLRUCache`.
- Optional Web Worker entry point (`@trihex/deckgl/worker`) with zero-copy `ArrayBuffer` transfers.

## Install

```bash
npm install trihex @trihex/deckgl @deck.gl/core @deck.gl/layers
```

## Quick Start

```ts
import { latLngToDualCell, hexDisk } from 'trihex';
import { TriHexLayer } from '@trihex/deckgl';

const origin = latLngToDualCell(37.7749, -122.4194, 8);
const cells = hexDisk(origin, 3);

const layer = new TriHexLayer({
  id: 'trihex-cells',
  data: cells,
  extruded: false,
  getFillColor: () => [0, 212, 255, 110],
});
```

Live demo: [TriHex Interactive Playground](https://otopman.github.io/trihex/)

# @trihex/arrow

Apache Arrow and GeoParquet adapter for [TriHex](../../README.md) 63-bit cell IDs.

- Defines the `trihex.cell` Arrow extension type (`Int64` storage, `{"layout":"trihex-63","version":1}`).
- Provides zero-copy `BigInt64Array` ↔ Arrow `Vector<Int64>` conversions (`cellsToArrowVector`, `arrowVectorToBigInt64Array`).
- Preserves extension and `dggs` schema metadata across Arrow IPC serialization.

See [docs/integrations/arrow-geoparquet.md](../../docs/integrations/arrow-geoparquet.md).

# @trihex/arrow

Apache Arrow and GeoParquet adapter for [TriHex](https://github.com/OTopman/trihex#readme) 63-bit cell IDs.

- Defines the `trihex.cell` Arrow extension type (`Int64` storage, `{"layout":"trihex-63","version":1}`).
- Provides zero-copy `BigInt64Array` ↔ Arrow `Vector<Int64>` conversions (`cellsToArrowVector`, `arrowVectorToBigInt64Array`).
- Preserves extension and `dggs` schema metadata across Arrow IPC serialization.

## Install

```bash
npm install trihex @trihex/arrow apache-arrow
```

## Quick Start

```ts
import { Table } from 'apache-arrow';
import { latLngToCell } from 'trihex';
import {
  cellsToArrowVector,
  createTriHexField,
  serializeArrowTable,
  withTriHexSchemaMetadata,
} from '@trihex/arrow';

const cells = new BigInt64Array([latLngToCell(37.7749, -122.4194, 9)]);
const vec = cellsToArrowVector(cells);
const table = new Table({ trihex: vec });
const schema = withTriHexSchemaMetadata(table.schema, { columnName: 'trihex', resolution: 9 });
const ipcBytes = serializeArrowTable(new Table(schema, table.batches));
```

See the full guide in [docs/integrations/arrow-geoparquet.md](https://github.com/OTopman/trihex/blob/main/docs/integrations/arrow-geoparquet.md).

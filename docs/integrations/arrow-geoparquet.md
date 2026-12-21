# TriHex Apache Arrow & GeoParquet Convention

The `@trihex/arrow` package (`packages/arrow/`) provides zero-copy `BigInt64Array` bindings between `trihex` and Apache Arrow.

## Extension Type Specification
- **Extension name:** `trihex.cell`
- **Physical storage type:** signed `Int64` (strictly non-negative 63-bit values)
- **Field metadata:**
  - `ARROW:extension:name`: `"trihex.cell"`
  - `ARROW:extension:metadata`: `{"layout":"trihex-63","version":1,"resolution":9,"mode":"triangle"}` (`resolution` and `mode` optional)

## GeoParquet File Metadata Convention
Store TriHex IDs in an `int64` column (default name `trihex`) and attach a `dggs` key to the Parquet/Arrow schema metadata:

```json
{
  "name": "trihex",
  "version": 1,
  "layout": "trihex-63",
  "column": "trihex",
  "resolution": 9,
  "mode": "triangle"
}
```

## Usage
```ts
import { Schema } from 'apache-arrow';
import { latLngToCell } from 'trihex';
import {
  arrowVectorToBigInt64Array,
  cellsToArrowVector,
  createTriHexField,
  withTriHexSchemaMetadata,
} from '@trihex/arrow';

const cells = [latLngToCell(6.5244, 3.3792, 9)];
const vec = cellsToArrowVector(new BigInt64Array(cells)); // zero-copy
const field = createTriHexField('trihex', { resolution: 9 });
const schema = withTriHexSchemaMetadata(new Schema([field]), { resolution: 9 });
const view = arrowVectorToBigInt64Array(vec); // zero-copy view
```

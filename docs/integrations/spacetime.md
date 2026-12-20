# TriHex Space-Time (4D) Indexing Guide

`TriHexId` reserves all 63 usable bits for space (bit 63 = 0, face ≤ 19 so bits 61–62 < `11`). Time is **never** packed inside a `TriHexId`; instead TriHex offers three explicit schemes in `src/spacetime.ts`.

## Scheme A: Composite Key (Recommended for SQL / BigQuery)
```sql
CREATE TABLE vehicle_pings (
    vehicle_id TEXT NOT NULL,
    cell_id    BIGINT NOT NULL,
    bucket     BIGINT NOT NULL,
    lat        DOUBLE PRECISION NOT NULL,
    lng        DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (cell_id, bucket, vehicle_id)
);

-- Query a parent region over a time window (100%-dense cell range + bucket range)
SELECT *
FROM vehicle_pings
WHERE cell_id BETWEEN $1 AND $2
  AND bucket BETWEEN $3 AND $4;
```

## Scheme B: 128-Bit Compound Key (Redis / Cassandra / KV)
`toSpaceTimeKey(cell, ts, '1m', 'int128')` packs `(cell << 64n) | bucket`, serialized as a 32-char hex string via `spaceTimeKeyToHex`.

For Redis Cluster, use the hash-tagged key helper aligned with `src/dispatch.ts`:
```ts
const key = formatSpaceTimeRedisKey('lagos', cellId, timeBucket(Date.now(), '1m'));
// -> "{lagos:00000017}:st:4e40000000005ea2:29954321"
```

## Scheme C: Tagged `packed64` Key (In-Memory Hot Paths)
Sets **bits 61–62 = `11`** (implying face ≥ 24, guaranteeing zero collision with any valid `TriHexId` across all 20 faces) for primal cells at resolution ≤ 11, leaving **30 bits for the time bucket** (~34 years at `1s`, ~340 years at `10s`, ~2,042 years at `1m`, extendable with `epochOffsetMs`).

## Trajectory Compression & Route Corridors
- `encodeTrajectory` / `decodeTrajectory`: lossless binary wire format combining RLE dwell times, bit-packed neighbor chain codes (2 bits primal / 3 bits dual, escape code for signal dropouts), and LEB128 varint timestamp deltas.
- `routeCorridor` + `checkCorridorStatus`: live `ON_ROUTE` / `OFF_ROUTE` / `EARLY` / `LATE` detection with `bufferK` hop expansion and `±timeSlackMs` tolerance.

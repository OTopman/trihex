import assert from 'node:assert';
import {
  bucketStartMs,
  cellDisk,
  checkCorridorStatus,
  decodeTrajectory,
  encodeTrajectory,
  formatSpaceTimeRedisKey,
  fromSpaceTimeKey,
  getCellNeighbors,
  hexToSpaceTimeKey,
  isInCorridor,
  isPackedSpaceTimeKey,
  isValidCell,
  latLngToCell,
  latLngToDualCell,
  routeCorridor,
  spaceTimeKeyToHex,
  spaceTimeRange,
  timeBucket,
  TimeGranularity,
  toSpaceTimeKey,
  TrajectoryPoint,
  TriHex,
} from '../src/index';

describe('Track 4: Space-Time (4D) Indexing', () => {
  describe('timeBucket & SpaceTimeKey schemes', () => {
    it('buckets timestamps accurately across all granularities', () => {
      const ts = Date.UTC(2026, 5, 15, 12, 34, 56);
      const granularities: TimeGranularity[] = ['1s', '10s', '30s', '1m', '5m', '15m', '1h', '1d'];
      for (const g of granularities) {
        const b = timeBucket(new Date(ts), g);
        const start = bucketStartMs(b, g);
        assert(start <= ts, `bucket start ${start} must be <= ${ts} for ${g}`);
        assert(bucketStartMs(b + 1n, g) > ts, `next bucket start must be > ${ts} for ${g}`);
      }

      // Custom epochOffsetMs allows fine-grained bucketing past Unix 2038/2106
      const epoch2026 = Date.UTC(2026, 0, 1);
      const bOff = timeBucket(ts, '1s', epoch2026);
      assert.strictEqual(bucketStartMs(bOff, '1s', epoch2026), ts);
      assert.throws(() => timeBucket(epoch2026 - 1000, '1s', epoch2026), RangeError);
    });

    it('round-trips composite, int128, and tagged packed64 keys cleanly', () => {
      const primal = latLngToCell(6.5244, 3.3792, 9);
      const dual = latLngToDualCell(37.7749, -122.4194, 6);
      const ts = Date.UTC(2026, 5, 15, 12, 0, 0);

      // Composite (primal + dual)
      const comp = toSpaceTimeKey(primal, ts, '1m', 'composite');
      assert.deepStrictEqual(fromSpaceTimeKey(comp, 'composite'), comp);
      const compDual = toSpaceTimeKey(dual, ts, '1m', 'composite');
      assert.deepStrictEqual(fromSpaceTimeKey(compDual, 'composite'), compDual);

      // int128 + 32-char hex round-trip
      const k128 = toSpaceTimeKey(dual, ts, '1m', 'int128');
      const hex = spaceTimeKeyToHex(k128);
      assert.strictEqual(hex.length, 32);
      assert.strictEqual(hexToSpaceTimeKey(hex), k128);
      assert.deepStrictEqual(fromSpaceTimeKey(k128, 'int128'), {
        cell: dual,
        bucket: timeBucket(ts, '1m'),
      });

      // packed64: tagged bits 61–62 = 11 guarantee zero collision with any valid TriHexId (even faces 16..19!)
      for (const faceCell of [primal, latLngToCell(0, 0, 9), latLngToCell(-45, 120, 11)]) {
        assert.strictEqual(isPackedSpaceTimeKey(faceCell), false);
      }
      // Exhaustively verify all 20 faces (0..19) are disjoint from packed64 tag bits.
      for (let f = 0; f < 20; f++) {
        assert.strictEqual(isPackedSpaceTimeKey(BigInt(f) << 58n), false, `face ${f} collided!`);
      }
      const k64 = toSpaceTimeKey(primal, ts, '10s', 'packed64');
      assert(k64 >= 0n && k64 <= 0x7fffffffffffffffn, 'must be non-negative signed 63-bit');
      assert.strictEqual(isPackedSpaceTimeKey(k64), true);
      assert.strictEqual(isValidCell(k64), false, 'packed64 must never pass isValidCell');
      assert.deepStrictEqual(fromSpaceTimeKey(k64, 'packed64'), {
        cell: primal,
        bucket: timeBucket(ts, '10s'),
      });

      // Reject res > 11 and dual cells for packed64
      assert.throws(() => toSpaceTimeKey(latLngToCell(0, 0, 12), ts, '1m', 'packed64'), RangeError);
      assert.throws(() => toSpaceTimeKey(dual, ts, '1m', 'packed64'), TypeError);
    });

    it('generates space-time query ranges and Redis hash-tagged keys', () => {
      const parent = latLngToCell(6.5244, 3.3792, 6);
      const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
      const t1 = Date.UTC(2026, 0, 1, 2, 0, 0);

      const compRange = spaceTimeRange(parent, 8, t0, t1, '15m', 'composite');
      assert.strictEqual(compRange.scheme, 'composite');
      assert.strictEqual(compRange.cellRange.end - compRange.cellRange.start + 1n, 16n);
      assert.strictEqual(compRange.bucketEnd - compRange.bucketStart, 8n);

      const packedRange = spaceTimeRange(parent, 6, t0, t1, '15m', 'packed64');
      assert(packedRange.end > packedRange.start);

      const redisKey = formatSpaceTimeRedisKey('lagos', parent, compRange.bucketStart);
      assert(/^\{lagos:[0-9a-f]{8}\}:st:[0-9a-f]{16}:\d+$/.test(redisKey), `bad key: ${redisKey}`);
    });
  });

  describe('Trajectory compression codec', () => {
    it('round-trips contiguous primal and dual trajectories losslessly (with dwell RLE)', () => {
      const t0 = 1_750_000_000_000;
      const points: TrajectoryPoint[] = [
        // Stationary dwell (5 pings in same cell)
        { lat: 6.5244, lng: 3.3792, t: t0 },
        { lat: 6.5244, lng: 3.3792, t: t0 + 1000 },
        { lat: 6.5244, lng: 3.3792, t: t0 + 4000 },
        // Moving across Lagos
        { lat: 6.58, lng: 3.36, t: t0 + 60_000 },
        { lat: 6.65, lng: 3.34, t: t0 + 120_000 },
        { lat: 6.72, lng: 3.39, t: t0 + 180_000 },
      ];

      for (const mode of ['triangle', 'hexDual'] as const) {
        const encoded = encodeTrajectory(points, 9, { mode });
        const decoded = decodeTrajectory(encoded);
        assert(decoded.length >= 2, 'expected multiple runs');
        assert.strictEqual(decoded[0].tEnter, t0);
        assert.strictEqual(decoded[decoded.length - 1].tExit, t0 + 180_000);
        assert(decoded[0].tExit >= t0 + 4000, 'dwell preserved across initial pings');
        // Re-encoding the decoded runs must yield identical bytes
        const reencoded = TriHex.compressRuns(decoded);
        assert.deepStrictEqual(reencoded, encoded);

        // Without interpolation, exact stationary dwell is precisely 4000 ms
        const rawEncoded = encodeTrajectory(points.slice(0, 3), 9, { mode, interpolate: false });
        const rawDecoded = decodeTrajectory(rawEncoded);
        assert.strictEqual(rawDecoded.length, 1);
        assert.strictEqual(rawDecoded[0].tExit - rawDecoded[0].tEnter, 4000);
      }
    });

    it('preserves discontinuous signal-dropout jumps via escape codes', () => {
      const t0 = 1_750_000_000_000;
      const points: TrajectoryPoint[] = [
        { lat: 6.5244, lng: 3.3792, t: t0 }, // Lagos
        { lat: 51.5074, lng: -0.1278, t: t0 + 600_000 }, // London jump
        { lat: 35.6895, lng: 139.6917, t: t0 + 1_200_000 }, // Tokyo jump
      ];
      const encoded = encodeTrajectory(points, 9, { interpolate: false });
      const decoded = decodeTrajectory(encoded);
      assert.strictEqual(decoded.length, 3);
      assert.strictEqual(decoded[0].cell, latLngToCell(6.5244, 3.3792, 9));
      assert.strictEqual(decoded[1].cell, latLngToCell(51.5074, -0.1278, 9));
      assert.strictEqual(decoded[2].cell, latLngToCell(35.6895, 139.6917, 9));
    });

    it('achieves high compression ratio on a synthetic 10,000-point trip', () => {
      const t0 = 1_750_000_000_000;
      const points: TrajectoryPoint[] = [];
      for (let i = 0; i < 10_000; i++) {
        points.push({
          lat: 6.42 + (i / 10_000) * 0.35,
          lng: 3.3 + Math.sin(i / 500) * 0.08,
          t: t0 + i * 1000,
        });
      }
      const rawJsonBytes = Buffer.byteLength(JSON.stringify(points), 'utf8');
      const compressed = encodeTrajectory(points, 9, { interpolate: true });
      const ratio = rawJsonBytes / compressed.byteLength;
      assert(ratio > 20, `expected >20x compression vs raw JSON, got ${ratio.toFixed(1)}x`);

      const decoded = decodeTrajectory(compressed);
      assert.strictEqual(decoded[0].tEnter, t0);
      assert.strictEqual(decoded[decoded.length - 1].tExit, t0 + 9_999 * 1000);

      // Corrupt magic byte rejected
      const bad = new Uint8Array(compressed);
      bad[0] = 0x00;
      assert.throws(() => decodeTrajectory(bad), /magic/i);
    });
  });

  describe('Time-windowed route corridors', () => {
    it('classifies ON_ROUTE, EARLY, LATE, and OFF_ROUTE accurately', () => {
      const route = [
        { lat: 6.4281, lng: 3.4219 },
        { lat: 6.5244, lng: 3.3792 },
        { lat: 6.6018, lng: 3.3515 },
      ];
      const t0 = 1_750_000_000_000;
      const etas = [t0, t0 + 600_000, t0 + 1_200_000];
      const corridor = routeCorridor(route, 8, {
        etaTimestamps: etas,
        bufferK: 1,
        timeSlackMs: 60_000,
      });

      const originCell = latLngToCell(route[0].lat, route[0].lng, 8);
      const nb = getCellNeighbors(originCell)[0];
      const farCell = latLngToCell(51.5074, -0.1278, 8);

      assert.strictEqual(checkCorridorStatus(corridor, originCell, t0), 'ON_ROUTE');
      assert.strictEqual(isInCorridor(corridor, originCell, t0), true);
      assert.strictEqual(checkCorridorStatus(corridor, nb, t0), 'ON_ROUTE');
      assert.strictEqual(checkCorridorStatus(corridor, originCell, t0 - 120_000), 'EARLY');
      const originWin = corridor.windows.get(originCell)!;
      assert.strictEqual(checkCorridorStatus(corridor, originCell, originWin.tMax + 1000), 'LATE');
      assert.strictEqual(isInCorridor(corridor, originCell, originWin.tMax + 1000), false);
      assert.strictEqual(checkCorridorStatus(corridor, farCell, t0), 'OFF_ROUTE');

      // Dual mode check
      const dualCorridor = routeCorridor(route, 7, {
        etaTimestamps: etas,
        mode: 'hexDual',
        bufferK: 1,
      });
      const dualOrigin = latLngToDualCell(route[0].lat, route[0].lng, 7);
      assert.strictEqual(isInCorridor(dualCorridor, dualOrigin, t0), true);
      assert(cellDisk(originCell, 1).every((c) => corridor.windows.has(c)));

      // Validation errors
      assert.throws(() => routeCorridor(route, 8, { etaTimestamps: [t0] }), RangeError);
      assert.throws(
        () => routeCorridor(route, 8, { etaTimestamps: [t0, t0 - 1, t0 + 1] }),
        RangeError
      );
    });
  });

  it('exposes all Track 4 helpers statically on TriHex', () => {
    assert.strictEqual(typeof TriHex.timeBucket, 'function');
    assert.strictEqual(typeof TriHex.bucketStartMs, 'function');
    assert.strictEqual(typeof TriHex.isPackedSpaceTimeKey, 'function');
    assert.strictEqual(typeof TriHex.toSpaceTimeKey, 'function');
    assert.strictEqual(typeof TriHex.fromSpaceTimeKey, 'function');
    assert.strictEqual(typeof TriHex.spaceTimeKeyToHex, 'function');
    assert.strictEqual(typeof TriHex.hexToSpaceTimeKey, 'function');
    assert.strictEqual(typeof TriHex.spaceTimeRange, 'function');
    assert.strictEqual(typeof TriHex.formatSpaceTimeRedisKey, 'function');
    assert.strictEqual(typeof TriHex.encodeTrajectory, 'function');
    assert.strictEqual(typeof TriHex.compressRuns, 'function');
    assert.strictEqual(typeof TriHex.decodeTrajectory, 'function');
    assert.strictEqual(typeof TriHex.routeToGeoPoints, 'function');
    assert.strictEqual(typeof TriHex.routeCorridor, 'function');
    assert.strictEqual(typeof TriHex.checkCorridorStatus, 'function');
    assert.strictEqual(typeof TriHex.isInCorridor, 'function');
  });
});

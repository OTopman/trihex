/**
 * Head-to-head comparative benchmark harness:
 *   TriHex (primal & dual)  vs  Uber H3 (h3-js)  vs  Google S2 (s2js)
 *
 * Methodology:
 *   - Area-matched district tier (H3 res 7 / TriHex primal res 11 & dual res 12 / S2 level 12)
 *   - Identical seeded global uniform sphere coordinates (no pole oversampling)
 *   - 5 interleaved rounds with rotated execution order to eliminate JIT/thermal ordering bias
 *   - Optional `--expose-gc` forced GC between rounds + explicit hardware & runtime disclosure
 *
 * Usage: npm run benchmark:comparative
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as h3 from 'h3-js';
import { s2 } from 's2js';
import { resolutionMatch } from '../../src/bridges';
import {
  cellArea,
  cellDisk,
  cellsToLatLngs,
  cellToBoundary,
  cellToChildren,
  cellToChildrenRange,
  cellToLatLng,
  cellToParent,
  dualCellToLatLng,
  getCellNeighbors,
  getHexDualBoundary,
  getHexNeighbors,
  gridDistance,
  hexRing,
  latLngsToCells,
  latLngToCell,
  latLngToDualCell,
  polygonToCells,
} from '../../src/index';

const EARTH_RADIUS_KM = 6371.0088;
const RAD2DEG = 180 / Math.PI;

interface BenchStats {
  name: string;
  runtime: string;
  opsPerSec: number;
  spreadPct: number;
  p50Us: number;
  p95Us: number;
  p99Us: number;
}

interface DistortionSummary {
  system: string;
  resolution: string;
  minKm2: number;
  maxKm2: number;
  meanKm2: number;
  maxMinRatio: number;
  cvPercent: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: Float64Array, p: number): number {
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] * (1 - (idx - lo)) + sorted[hi] * (idx - lo);
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

let sink = 0;

interface Entry {
  name: string;
  runtime: string;
  iters: number;
  fn: (i: number) => unknown;
}

function runInterleaved(entries: Entry[], rounds = 5, warmup = 300): BenchStats[] {
  for (const e of entries) {
    for (let i = 0; i < warmup; i++) sink ^= e.fn(i) ? 1 : 0;
  }

  const acc = new Map(
    entries.map((e) => [
      e.name,
      { ops: [] as number[], p50: [] as number[], p95: [] as number[], p99: [] as number[] },
    ])
  );

  for (let r = 0; r < rounds; r++) {
    const offset = r % entries.length;
    for (let k = 0; k < entries.length; k++) {
      const e = entries[(k + offset) % entries.length];
      if (typeof global.gc === 'function') global.gc();
      const samples = new Float64Array(e.iters);
      const tStart = process.hrtime.bigint();
      for (let i = 0; i < e.iters; i++) {
        const s = process.hrtime.bigint();
        const res = e.fn(i);
        samples[i] = Number(process.hrtime.bigint() - s) / 1000;
        sink ^= res ? 1 : 0;
      }
      const totalSec = Number(process.hrtime.bigint() - tStart) / 1e9;
      samples.sort();
      const rec = acc.get(e.name)!;
      rec.ops.push(e.iters / totalSec);
      rec.p50.push(percentile(samples, 50));
      rec.p95.push(percentile(samples, 95));
      rec.p99.push(percentile(samples, 99));
    }
  }

  return entries.map((e) => {
    const rec = acc.get(e.name)!;
    const medOps = Math.round(median(rec.ops));
    const minOps = Math.min(...rec.ops);
    const maxOps = Math.max(...rec.ops);
    return {
      name: e.name,
      runtime: e.runtime,
      opsPerSec: medOps,
      spreadPct: Number((((maxOps - minOps) / medOps) * 100).toFixed(1)),
      p50Us: Number(median(rec.p50).toFixed(2)),
      p95Us: Number(median(rec.p95).toFixed(2)),
      p99Us: Number(median(rec.p99).toFixed(2)),
    };
  });
}

function summarizeDistortion(
  system: string,
  resolution: string,
  areas: number[]
): DistortionSummary {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const a of areas) {
    if (a < min) min = a;
    if (a > max) max = a;
    sum += a;
  }
  const mean = sum / areas.length;
  let sq = 0;
  for (const a of areas) sq += (a - mean) ** 2;
  const cv = (Math.sqrt(sq / areas.length) / mean) * 100;
  return {
    system,
    resolution,
    minKm2: Number(min.toPrecision(5)),
    maxKm2: Number(max.toPrecision(5)),
    meanKm2: Number(mean.toPrecision(5)),
    maxMinRatio: Number((max / min).toFixed(3)),
    cvPercent: Number(cv.toFixed(2)),
  };
}

function matchS2LevelForH3(h3Res: number): number {
  const h3Area = h3.getHexagonAreaAvg(h3Res, h3.UNITS.km2);
  let best = 0;
  let bestDiff = Infinity;
  for (let l = 0; l <= 30; l++) {
    const s2Area = 510_072_000 / (6 * 4 ** l);
    const diff = Math.abs(Math.log(s2Area / h3Area));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = l;
    }
  }
  return best;
}

function main(): void {
  const rand = mulberry32(0xb34c4);
  const N_PTS = 10_000;
  const points: { lat: number; lng: number }[] = [];
  const batchCoords = new Float64Array(N_PTS * 2);
  for (let i = 0; i < N_PTS; i++) {
    const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
    const lng = (rand() * 2 - 1) * 180;
    points.push({ lat, lng });
    batchCoords[i * 2] = lat;
    batchCoords[i * 2 + 1] = lng;
  }

  const h3Res = 7;
  const triRes = resolutionMatch('h3', h3Res, 'triangle');
  const dualRes = resolutionMatch('h3', h3Res, 'hexDual');
  const s2Level = matchS2LevelForH3(h3Res);

  const triCells = points.map((p) => latLngToCell(p.lat, p.lng, triRes));
  const dualCells = points.map((p) => latLngToDualCell(p.lat, p.lng, dualRes));
  const h3Cells = points.map((p) => h3.latLngToCell(p.lat, p.lng, h3Res));
  const s2Cells = points.map((p) =>
    s2.cellid.parent(s2.cellid.fromLatLng(s2.LatLng.fromDegrees(p.lat, p.lng)), s2Level)
  );

  const triPairs3 = triCells.slice(0, 1_000).map((c) => {
    const disk = cellDisk(c, 3);
    return [c, disk[disk.length - 1]] as const;
  });
  const h3Pairs3 = h3Cells.slice(0, 1_000).map((c) => {
    const disk = h3.gridDisk(c, 3);
    return [c, disk[disk.length - 1]] as const;
  });

  const batchOutIds = new BigInt64Array(N_PTS);
  const batchOutCoords = new Float64Array(N_PTS * 2);
  const batchTriCells = latLngsToCells(batchCoords, triRes);

  const box = [
    { lat: 6.42, lng: 3.32 },
    { lat: 6.42, lng: 3.52 },
    { lat: 6.62, lng: 3.52 },
    { lat: 6.62, lng: 3.32 },
    { lat: 6.42, lng: 3.32 },
  ];
  const h3Box = box.map((p): [number, number] => [p.lat, p.lng]);

  const workloads: Record<string, BenchStats[]> = {
    encode: runInterleaved([
      {
        name: `TriHex primal (res ${triRes})`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => latLngToCell(points[i].lat, points[i].lng, triRes),
      },
      {
        name: `TriHex dual (res ${dualRes})`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => latLngToDualCell(points[i].lat, points[i].lng, dualRes),
      },
      {
        name: `H3 (res ${h3Res})`,
        runtime: 'C/WASM',
        iters: N_PTS,
        fn: (i) => h3.latLngToCell(points[i].lat, points[i].lng, h3Res),
      },
      {
        name: `S2 (level ${s2Level})`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) =>
          s2.cellid.parent(
            s2.cellid.fromLatLng(s2.LatLng.fromDegrees(points[i].lat, points[i].lng)),
            s2Level
          ),
      },
    ]),
    decode: runInterleaved([
      {
        name: `TriHex primal cellToLatLng`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => cellToLatLng(triCells[i]),
      },
      {
        name: `TriHex dual dualCellToLatLng`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => dualCellToLatLng(dualCells[i]),
      },
      {
        name: `H3 cellToLatLng`,
        runtime: 'C/WASM',
        iters: N_PTS,
        fn: (i) => h3.cellToLatLng(h3Cells[i]),
      },
      {
        name: `S2 cellid.latLng`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => s2.cellid.latLng(s2Cells[i]),
      },
    ]),
    neighbors1: runInterleaved([
      {
        name: `TriHex primal getCellNeighbors`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => getCellNeighbors(triCells[i]),
      },
      {
        name: `TriHex dual getHexNeighbors`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => getHexNeighbors(dualCells[i]),
      },
      {
        name: `H3 gridDisk(k=1)`,
        runtime: 'C/WASM',
        iters: 5_000,
        fn: (i) => h3.gridDisk(h3Cells[i], 1),
      },
      {
        name: `S2 edgeNeighbors`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => s2.cellid.edgeNeighbors(s2Cells[i]),
      },
    ]),
    kRing3: runInterleaved([
      {
        name: `TriHex primal cellDisk(k=3)`,
        runtime: 'JS/TS',
        iters: 2_000,
        fn: (i) => cellDisk(triCells[i], 3),
      },
      {
        name: `TriHex dual hexRing(k=3)`,
        runtime: 'JS/TS',
        iters: 2_000,
        fn: (i) => hexRing(dualCells[i], 3),
      },
      {
        name: `H3 gridDisk(k=3)`,
        runtime: 'C/WASM',
        iters: 2_000,
        fn: (i) => h3.gridDisk(h3Cells[i], 3),
      },
    ]),
    kRing5: runInterleaved([
      {
        name: `TriHex primal cellDisk(k=5)`,
        runtime: 'JS/TS',
        iters: 1_000,
        fn: (i) => cellDisk(triCells[i], 5),
      },
      {
        name: `TriHex dual hexRing(k=5)`,
        runtime: 'JS/TS',
        iters: 1_000,
        fn: (i) => hexRing(dualCells[i], 5),
      },
      {
        name: `H3 gridDisk(k=5)`,
        runtime: 'C/WASM',
        iters: 1_000,
        fn: (i) => h3.gridDisk(h3Cells[i], 5),
      },
    ]),
    gridDistance3: runInterleaved([
      {
        name: `TriHex primal gridDistance (d≈3)`,
        runtime: 'JS/TS',
        iters: 1_000,
        fn: (i) => gridDistance(triPairs3[i][0], triPairs3[i][1]),
      },
      {
        name: `H3 gridDistance (d≈3)`,
        runtime: 'C/WASM',
        iters: 1_000,
        fn: (i) => h3.gridDistance(h3Pairs3[i][0], h3Pairs3[i][1]),
      },
    ]),
    hierarchy: runInterleaved([
      {
        name: `TriHex cellToParent (Δ1)`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => cellToParent(triCells[i], triRes - 1),
      },
      {
        name: `H3 cellToParent (Δ1)`,
        runtime: 'C/WASM',
        iters: N_PTS,
        fn: (i) => h3.cellToParent(h3Cells[i], h3Res - 1),
      },
      {
        name: `S2 cellid.parent (Δ1)`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => s2.cellid.parent(s2Cells[i], s2Level - 1),
      },
      {
        name: `TriHex cellToChildren (4)`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => cellToChildren(triCells[i], triRes + 1),
      },
      {
        name: `TriHex cellToChildrenRange (O(1))`,
        runtime: 'JS/TS',
        iters: N_PTS,
        fn: (i) => cellToChildrenRange(triCells[i], triRes + 1),
      },
      {
        name: `H3 cellToChildren (7)`,
        runtime: 'C/WASM',
        iters: 5_000,
        fn: (i) => h3.cellToChildren(h3Cells[i], h3Res + 1),
      },
      {
        name: `S2 cellid.children (4)`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => s2.cellid.children(s2Cells[i]),
      },
    ]),
    boundary: runInterleaved([
      {
        name: `TriHex primal cellToBoundary (3v)`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => cellToBoundary(triCells[i]),
      },
      {
        name: `TriHex dual getHexDualBoundary (5-6v)`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => getHexDualBoundary(dualCells[i]),
      },
      {
        name: `H3 cellToBoundary (5-6v)`,
        runtime: 'C/WASM',
        iters: 5_000,
        fn: (i) => h3.cellToBoundary(h3Cells[i]),
      },
      {
        name: `S2 Cell.vertex(0..3) (4v)`,
        runtime: 'JS/TS',
        iters: 5_000,
        fn: (i) => {
          const c = s2.Cell.fromCellID(s2Cells[i]);
          return [c.vertex(0), c.vertex(1), c.vertex(2), c.vertex(3)];
        },
      },
    ]),
    polyfill: runInterleaved(
      [
        {
          name: `TriHex polygonToCells (res ${triRes})`,
          runtime: 'JS/TS',
          iters: 200,
          fn: () => polygonToCells(box, triRes),
        },
        {
          name: `H3 polygonToCells (res ${h3Res})`,
          runtime: 'C/WASM',
          iters: 200,
          fn: () => h3.polygonToCells(h3Box, h3Res),
        },
      ],
      3,
      10
    ),
    batch10k: runInterleaved(
      [
        {
          name: `TriHex latLngsToCells (10k)`,
          runtime: 'JS/TS',
          iters: 40,
          fn: () => latLngsToCells(batchCoords, triRes, batchOutIds),
        },
        {
          name: `H3 loop latLngToCell (10k)`,
          runtime: 'C/WASM',
          iters: 40,
          fn: () => {
            const out = new Array<string>(N_PTS);
            for (let i = 0; i < N_PTS; i++) {
              out[i] = h3.latLngToCell(batchCoords[i * 2], batchCoords[i * 2 + 1], h3Res);
            }
            return out;
          },
        },
        {
          name: `S2 loop fromLatLng+parent (10k)`,
          runtime: 'JS/TS',
          iters: 40,
          fn: () => {
            const out = new BigInt64Array(N_PTS);
            for (let i = 0; i < N_PTS; i++) {
              out[i] = s2.cellid.parent(
                s2.cellid.fromLatLng(
                  s2.LatLng.fromDegrees(batchCoords[i * 2], batchCoords[i * 2 + 1])
                ),
                s2Level
              );
            }
            return out;
          },
        },
        {
          name: `TriHex cellsToLatLngs (10k)`,
          runtime: 'JS/TS',
          iters: 40,
          fn: () => cellsToLatLngs(batchTriCells, batchOutCoords),
        },
        {
          name: `H3 loop cellToLatLng (10k)`,
          runtime: 'C/WASM',
          iters: 40,
          fn: () => {
            const out = new Float64Array(N_PTS * 2);
            for (let i = 0; i < N_PTS; i++) {
              const c = h3.cellToLatLng(h3Cells[i]);
              out[i * 2] = c[0];
              out[i * 2 + 1] = c[1];
            }
            return out;
          },
        },
        {
          name: `S2 loop cellid.latLng (10k)`,
          runtime: 'JS/TS',
          iters: 40,
          fn: () => {
            const out = new Float64Array(N_PTS * 2);
            for (let i = 0; i < N_PTS; i++) {
              const c = s2.cellid.latLng(s2Cells[i]);
              out[i * 2] = c.lat * RAD2DEG;
              out[i * 2 + 1] = c.lng * RAD2DEG;
            }
            return out;
          },
        },
      ],
      3,
      5
    ),
  };

  const sampleN = 2_000;
  const distortion: DistortionSummary[] = [
    summarizeDistortion(
      'TriHex primal',
      `res ${triRes}`,
      triCells.slice(0, sampleN).map((id) => cellArea(id, 'km2'))
    ),
    summarizeDistortion(
      'TriHex dual',
      `res ${dualRes}`,
      dualCells.slice(0, sampleN).map((id) => cellArea(id, 'km2'))
    ),
    summarizeDistortion(
      'H3',
      `res ${h3Res}`,
      h3Cells.slice(0, sampleN).map((id) => h3.cellArea(id, h3.UNITS.km2))
    ),
    summarizeDistortion(
      'S2',
      `level ${s2Level}`,
      s2Cells
        .slice(0, sampleN)
        .map((id) => s2.Cell.fromCellID(id).exactArea() * EARTH_RADIUS_KM * EARTH_RADIUS_KM)
    ),
  ];

  const env = {
    date: new Date().toISOString().slice(0, 10),
    node: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model ?? 'unknown',
    cpus: os.cpus().length,
    memoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    exposeGc: typeof global.gc === 'function',
    h3Version: JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../node_modules/h3-js/package.json'), 'utf8')
    ).version,
    s2jsVersion: JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../node_modules/s2js/package.json'), 'utf8')
    ).version,
    matchedResolutions: { h3Res, triRes, dualRes, s2Level },
    sinkCheck: sink & 1,
  };

  const out = { env, workloads, distortion };
  fs.writeFileSync(path.join(__dirname, 'latest.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
}

main();

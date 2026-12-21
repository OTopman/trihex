/**
 * Generates empirical spherical area distortion statistics for TriHex primal triangles
 * (resolutions 0..12) and dual Voronoi cells (resolutions 0..10).
 *
 * Exhaustive enumeration is used at coarse resolutions (primal 0..4, dual 0..3);
 * deterministic stratified global sampling (seeded PRNG + all 12 pentagons) is used
 * at finer resolutions.
 *
 * Usage: npm run spec:distortion
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  cellArea,
  getPentagonCells,
  getResolutionDualCells,
  isPentagon,
  latLngToCell,
  latLngToDualCell,
  packTriHexId,
} from '../src/index';

export interface DistortionRow {
  mode: 'triangle' | 'hexDual';
  resolution: number;
  exhaustive: boolean;
  sampleCount: number;
  globalCellCount: number;
  minAreaKm2: number;
  maxAreaKm2: number;
  meanAreaKm2: number;
  maxMinRatio: number;
  cvPercent: number;
  pentagonToHexRatio?: number;
}

export interface DistortionReport {
  generatedAt: string;
  primal: DistortionRow[];
  dual: DistortionRow[];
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

function summarizeAreas(
  mode: 'triangle' | 'hexDual',
  resolution: number,
  areas: number[],
  exhaustive: boolean,
  pentAreas?: number[]
): DistortionRow {
  const n = areas.length;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const a of areas) {
    if (a < min) min = a;
    if (a > max) max = a;
    sum += a;
  }
  const mean = sum / n;
  let sqDiff = 0;
  for (const a of areas) {
    const d = a - mean;
    sqDiff += d * d;
  }
  const std = Math.sqrt(sqDiff / n);
  const globalCellCount = mode === 'hexDual' ? 10 * 4 ** resolution + 2 : 20 * 4 ** resolution;

  const row: DistortionRow = {
    mode,
    resolution,
    exhaustive,
    sampleCount: n,
    globalCellCount,
    minAreaKm2: Number(min.toPrecision(8)),
    maxAreaKm2: Number(max.toPrecision(8)),
    meanAreaKm2: Number(mean.toPrecision(8)),
    maxMinRatio: Number((max / min).toFixed(4)),
    cvPercent: Number(((std / mean) * 100).toFixed(3)),
  };

  if (pentAreas && pentAreas.length > 0 && areas.length > pentAreas.length) {
    const pMean = pentAreas.reduce((a, b) => a + b, 0) / pentAreas.length;
    const hexAreas = areas.filter((a) => !pentAreas.includes(a));
    if (hexAreas.length > 0) {
      const hMean = hexAreas.reduce((a, b) => a + b, 0) / hexAreas.length;
      row.pentagonToHexRatio = Number((pMean / hMean).toFixed(4));
    }
  }

  return row;
}

function computePrimal(): DistortionRow[] {
  const rand = mulberry32(0xd15701);
  const rows: DistortionRow[] = [];

  for (let res = 0; res <= 12; res++) {
    const areas: number[] = [];
    if (res <= 4) {
      const perFace = 1 << (res * 2);
      for (let f = 0; f < 20; f++) {
        for (let m = 0; m < perFace; m++) {
          areas.push(cellArea(packTriHexId(f, res, BigInt(m)), 'km2'));
        }
      }
      rows.push(summarizeAreas('triangle', res, areas, true));
    } else {
      const sampleCount = 5000;
      for (let i = 0; i < sampleCount; i++) {
        const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
        const lng = (rand() * 2 - 1) * 180;
        areas.push(cellArea(latLngToCell(lat, lng, res), 'km2'));
      }
      rows.push(summarizeAreas('triangle', res, areas, false));
    }
  }
  return rows;
}

function computeDual(): DistortionRow[] {
  const rand = mulberry32(0xd15702);
  const rows: DistortionRow[] = [];

  for (let res = 0; res <= 10; res++) {
    const areas: number[] = [];
    const pentAreas: number[] = [];
    if (res <= 3) {
      const cells = getResolutionDualCells(res);
      for (const id of cells) {
        const a = cellArea(id, 'km2');
        areas.push(a);
        if (isPentagon(id)) pentAreas.push(a);
      }
      rows.push(summarizeAreas('hexDual', res, areas, true, pentAreas));
    } else {
      const pents = getPentagonCells(res);
      for (const p of pents) {
        const a = cellArea(p, 'km2');
        areas.push(a);
        pentAreas.push(a);
      }
      const sampleCount = 2000;
      for (let i = 0; i < sampleCount; i++) {
        const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
        const lng = (rand() * 2 - 1) * 180;
        const id = latLngToDualCell(lat, lng, res);
        areas.push(cellArea(id, 'km2'));
      }
      rows.push(summarizeAreas('hexDual', res, areas, false, pentAreas));
    }
  }
  return rows;
}

function toMarkdownTable(rows: DistortionRow[], includePentRatio: boolean): string {
  const header = includePentRatio
    ? '| Res | Scope | Global Cells | Min Area (km²) | Max Area (km²) | Mean Area (km²) | Max/Min | CV (%) | Pent/Hex |'
    : '| Res | Scope | Global Cells | Min Area (km²) | Max Area (km²) | Mean Area (km²) | Max/Min | CV (%) |';
  const sep = includePentRatio
    ? '| :-- | :-- | --: | --: | --: | --: | --: | --: | --: |'
    : '| :-- | :-- | --: | --: | --: | --: | --: | --: |';
  const lines = rows.map((r) => {
    const scope = r.exhaustive ? 'exhaustive' : `sample (${r.sampleCount.toLocaleString()})`;
    const base = `| ${r.resolution} | ${scope} | ${r.globalCellCount.toLocaleString()} | ${r.minAreaKm2.toPrecision(5)} | ${r.maxAreaKm2.toPrecision(5)} | ${r.meanAreaKm2.toPrecision(5)} | ${r.maxMinRatio.toFixed(3)} | ${r.cvPercent.toFixed(2)}% |`;
    return includePentRatio ? `${base} ${r.pentagonToHexRatio?.toFixed(3) ?? '—'} |` : base;
  });
  return [header, sep, ...lines].join('\n');
}

function main(): void {
  const report: DistortionReport = {
    generatedAt: new Date().toISOString().slice(0, 10),
    primal: computePrimal(),
    dual: computeDual(),
  };

  const outDir = path.resolve(__dirname, '..', 'docs', 'spec');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'distortion.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');

  console.log(`✓ Wrote ${outPath}\n`);
  console.log('### Primal Triangles\n');
  console.log(toMarkdownTable(report.primal, false));
  console.log('\n### Dual Voronoi Cells\n');
  console.log(toMarkdownTable(report.dual, true));
}

main();

#!/usr/bin/env node
/**
 * TriHex build pipeline.
 *
 *  1. Clean dist/ (prevents stale artifacts).
 *  2. tsc → per-module CommonJS + .d.ts (shared module instances across entry points).
 *  3. esbuild → ESM with code splitting (shared chunks, single module instance per process).
 *  4. dist/esm/package.json marker ({"type":"module"}).
 *  5. Browser bundle for the static visualizer.
 *
 * Public entry points are declared in scripts/entry-points.cjs.
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { ENTRY_POINTS } = require('./entry-points.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

function step(label, fn) {
  const start = process.hrtime.bigint();
  fn();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  console.log(`✓ ${label} (${ms.toFixed(0)} ms)`);
}

function runTsc() {
  const tscBin = require.resolve('typescript/bin/tsc');
  const result = spawnSync(process.execPath, [tscBin, '-p', path.join(ROOT, 'tsconfig.json')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`tsc failed with exit code ${result.status}`);
  }
}

function buildEsm() {
  const entryPoints = {};
  for (const ep of ENTRY_POINTS) {
    entryPoints[ep.name] = path.join(ROOT, ep.src);
  }
  esbuild.buildSync({
    entryPoints,
    outdir: path.join(DIST, 'esm'),
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    packages: 'external',
    chunkNames: 'chunks/[name]-[hash]',
    logLevel: 'warning',
  });
  fs.writeFileSync(path.join(DIST, 'esm', 'package.json'), '{"type": "module"}\n');
}

function buildVisualizer() {
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'src/index.ts')],
    outfile: path.join(ROOT, 'visualizer', 'trihex.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'warning',
  });
}

function buildCloudUdf() {
  const outDir = path.join(ROOT, 'sql', 'cloud');
  const outFile = path.join(outDir, 'trihex.udf.js');
  fs.mkdirSync(outDir, { recursive: true });
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'scripts', 'sql', 'udf-entry.ts')],
    outfile: outFile,
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'TriHexLib',
    platform: 'neutral',
    target: 'es2020',
    logLevel: 'warning',
  });

  // Embed the bundle into the Snowflake CREATE FUNCTION script (generated, gitignored).
  const templatePath = path.join(ROOT, 'scripts', 'sql', 'cloud', 'snowflake.template.sql');
  const snowflakeOut = path.join(outDir, 'snowflake', 'create_functions.sql');
  const bundle = fs.readFileSync(outFile, 'utf8').trim();
  const template = fs.readFileSync(templatePath, 'utf8');
  fs.mkdirSync(path.dirname(snowflakeOut), { recursive: true });
  fs.writeFileSync(snowflakeOut, template.replace('/*__TRIHEX_BUNDLE__*/', bundle));
}

function main() {
  step('clean dist/', () => fs.rmSync(DIST, { recursive: true, force: true }));
  step('tsc (CommonJS + declarations)', runTsc);
  step('esbuild (ESM, code splitting)', buildEsm);
  step('esbuild (visualizer bundle)', buildVisualizer);
  step('esbuild (cloud JS UDF bundle)', buildCloudUdf);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

#!/usr/bin/env node
/**
 * Packed-tarball smoke test.
 *
 * 1. `npm pack` the package (or use the tarball given as argv[2]).
 * 2. Verify the tarball contents (no tests, fixtures, coverage or generated docs).
 * 3. Extract it (with a built-in, dependency-free tar reader) into a throwaway consumer
 *    project's node_modules/trihex. trihex has zero runtime dependencies, so
 *    extraction is a complete install.
 * 4. Run a CommonJS and an ESM consumer against it.
 *
 * Runs on any Node >= 18 without dev dependencies, so CI uses it to verify
 * runtime compatibility on older Node versions.
 */
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const FORBIDDEN_PREFIXES = [
  'package/test/',
  'package/conformance/',
  'package/coverage/',
  'package/docs/',
  'package/benchmarks/',
  'package/node_modules/',
];
const REQUIRED_FILES = [
  'package/package.json',
  'package/dist/index.js',
  'package/dist/index.d.ts',
  'package/dist/esm/index.js',
  'package/dist/esm/package.json',
  'package/dist/dispatch.js',
  'package/dist/esm/dispatch.js',
  'package/dist/raster/index.js',
  'package/dist/esm/raster/index.js',
  'package/dist/ogc/index.js',
  'package/dist/esm/ogc/index.js',
  'package/dist/bridges/index.js',
  'package/dist/esm/bridges/index.js',
  'package/sql/postgres/trihex.sql',
  'package/sql/postgres/trihex_postgis.sql',
  'package/sql/cloud/trihex.udf.js',
  'package/sql/cloud/bigquery/create_functions.sql',
  'package/sql/cloud/snowflake/create_functions.sql',
  'package/sql/duckdb/trihex_macros.sql',
  'package/sql/clickhouse/trihex_udfs.sql',
  'package/sql/clickhouse/trihex-udf.mjs',
];

function packTarball(workDir) {
  const output = execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', workDir],
    {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      shell: process.platform === 'win32',
    }
  );
  const [info] = JSON.parse(output);
  return path.join(workDir, info.filename);
}

/**
 * Minimal dependency-free reader for npm's gzipped ustar tarballs.
 * Supports regular files, directories and PAX extended headers (long paths).
 */
function readTarball(tarball) {
  const buf = zlib.gunzipSync(fs.readFileSync(tarball));
  const files = new Map();
  let offset = 0;
  let paxPath = null;

  const str = (start, len) => buf.toString('utf8', start, start + len).replace(/\0.*$/s, '');

  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const name = str(offset, 100);
    const size = parseInt(str(offset + 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    const prefix = str(offset + 345, 155);
    const dataStart = offset + 512;
    const data = buf.subarray(dataStart, dataStart + size);

    if (type === 'x') {
      const match = /\d+ path=([^\n]+)\n/.exec(data.toString('utf8'));
      paxPath = match ? match[1] : null;
    } else {
      const fullName = paxPath ?? (prefix ? `${prefix}/${name}` : name);
      paxPath = null;
      if (type === '0' || type === '\0') {
        files.set(fullName, Buffer.from(data));
      }
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return files;
}

function verifyContents(files) {
  const entries = [...files.keys()];
  const forbidden = entries.filter((e) => FORBIDDEN_PREFIXES.some((p) => e.startsWith(p)));
  if (forbidden.length > 0) {
    throw new Error(`Tarball contains forbidden files:\n  ${forbidden.join('\n  ')}`);
  }
  const missing = REQUIRED_FILES.filter((f) => !entries.includes(f));
  if (missing.length > 0) {
    throw new Error(`Tarball is missing required files:\n  ${missing.join('\n  ')}`);
  }
  console.log(`✓ tarball contents verified (${entries.length} files)`);
}

const CJS_CONSUMER = `
const assert = require('node:assert');
const trihex = require('trihex');
const { DispatchEngine } = require('trihex/dispatch');
const cell = trihex.latLngToCell(6.5244, 3.3792, 9);
assert.strictEqual(typeof cell, 'bigint');
assert(trihex.cellArea(cell, 'km2') > 0);
const mp = trihex.cellsToMultiPolygon([cell]);
assert.strictEqual(mp.type, 'MultiPolygon');
assert.strictEqual(typeof new DispatchEngine(), 'object');
trihex.setTopologyCluster(cell, 7);
assert.strictEqual(trihex.getTopologyCluster(cell), 7);
console.log('✓ CommonJS consumer OK');
`;

const ESM_CONSUMER = `
import assert from 'node:assert';
import TriHex, { latLngToCell, cellArea, cellsToMultiPolygon } from 'trihex';
import { DispatchEngine } from 'trihex/dispatch';
const cell = latLngToCell(6.5244, 3.3792, 9);
assert.strictEqual(typeof cell, 'bigint');
assert(cellArea(cell, 'km2') > 0);
assert.strictEqual(cellsToMultiPolygon([cell]).type, 'MultiPolygon');
assert.strictEqual(typeof TriHex.latLngToCell, 'function');
assert.strictEqual(typeof new DispatchEngine(), 'object');
console.log('✓ ESM consumer OK');
`;

function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trihex-pack-'));
  try {
    const tarball = process.argv[2] ? path.resolve(process.argv[2]) : packTarball(workDir);
    console.log(`• tarball: ${tarball}`);
    const files = readTarball(tarball);
    verifyContents(files);

    const consumer = path.join(workDir, 'consumer');
    const installDir = path.join(consumer, 'node_modules', 'trihex');
    for (const [name, data] of files) {
      const relative = name.replace(/^package\//, '');
      const target = path.join(installDir, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
    fs.writeFileSync(
      path.join(consumer, 'package.json'),
      JSON.stringify({ name: 'trihex-consumer', private: true }, null, 2)
    );
    fs.writeFileSync(path.join(consumer, 'cjs-consumer.cjs'), CJS_CONSUMER);
    fs.writeFileSync(path.join(consumer, 'esm-consumer.mjs'), ESM_CONSUMER);

    const runNode = (file) =>
      execFileSync(process.execPath, [file], {
        cwd: consumer,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
      });
    process.stdout.write(runNode('cjs-consumer.cjs'));
    process.stdout.write(runNode('esm-consumer.mjs'));
    console.log(`✓ pack smoke test passed on Node ${process.version}`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error(`✗ pack smoke test failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

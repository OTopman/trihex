#!/usr/bin/env node
/**
 * Packed-tarball smoke test for the companion @trihex/* workspace packages:
 *   - @trihex/arrow  (packages/arrow)
 *   - @trihex/deckgl (packages/deckgl)
 *   - @trihex/tiles  (packages/tiles)
 *
 * 1. Packs root `trihex` and each companion package via `npm pack --ignore-scripts`.
 * 2. Verifies each companion tarball's contents (required dist/CJS/ESM/types/LICENSE/README,
 *    zero test/script/node_modules leaks, zero monorepo `../../dist` path leaks).
 * 3. Extracts the tarballs into an isolated throwaway consumer project (linking peer/runtime
 *    dependencies from root `node_modules`) and exercises CJS, ESM, and CLI entry points.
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
  'package/scripts/',
  'package/node_modules/',
  'package/coverage/',
];

const COMPANION_PACKAGES = [
  {
    name: '@trihex/arrow',
    dir: path.join(ROOT, 'packages', 'arrow'),
    installSubpath: ['@trihex', 'arrow'],
    requiredFiles: [
      'package/package.json',
      'package/LICENSE',
      'package/README.md',
      'package/dist/index.js',
      'package/dist/index.d.ts',
      'package/dist/esm/index.js',
      'package/dist/esm/package.json',
    ],
  },
  {
    name: '@trihex/deckgl',
    dir: path.join(ROOT, 'packages', 'deckgl'),
    installSubpath: ['@trihex', 'deckgl'],
    requiredFiles: [
      'package/package.json',
      'package/LICENSE',
      'package/README.md',
      'package/dist/index.js',
      'package/dist/index.d.ts',
      'package/dist/worker.js',
      'package/dist/worker.d.ts',
      'package/dist/esm/index.js',
      'package/dist/esm/worker.js',
      'package/dist/esm/package.json',
    ],
  },
  {
    name: '@trihex/tiles',
    dir: path.join(ROOT, 'packages', 'tiles'),
    installSubpath: ['@trihex', 'tiles'],
    requiredFiles: [
      'package/package.json',
      'package/LICENSE',
      'package/README.md',
      'package/dist/index.js',
      'package/dist/index.d.ts',
      'package/dist/cli.js',
      'package/dist/esm/index.js',
      'package/dist/esm/package.json',
    ],
  },
];

function packTarball(pkgDir, workDir) {
  const args = ['pack', '--ignore-scripts', '--json', '--pack-destination', workDir];
  if (process.env.NPM_CONFIG_CACHE) {
    args.push('--cache', process.env.NPM_CONFIG_CACHE);
  }
  const output = execFileSync('npm', args, {
    cwd: pkgDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    shell: process.platform === 'win32',
  });
  const [info] = JSON.parse(output);
  return path.join(workDir, info.filename);
}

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

function extractTarball(files, targetDir) {
  for (const [name, data] of files) {
    const relative = name.replace(/^package\//, '');
    const target = path.join(targetDir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}

function verifyCompanionTarball(spec, files) {
  const entries = [...files.keys()];
  const forbidden = entries.filter((e) => FORBIDDEN_PREFIXES.some((p) => e.startsWith(p)));
  if (forbidden.length > 0) {
    throw new Error(`${spec.name} tarball contains forbidden files:\n  ${forbidden.join('\n  ')}`);
  }
  const missing = spec.requiredFiles.filter((f) => !entries.includes(f));
  if (missing.length > 0) {
    throw new Error(`${spec.name} tarball is missing required files:\n  ${missing.join('\n  ')}`);
  }

  // Ensure emitted JS/d.ts artifacts never leak monorepo-relative paths.
  for (const [name, data] of files) {
    if (!name.startsWith('package/dist/')) continue;
    if (!name.endsWith('.js') && !name.endsWith('.d.ts')) continue;
    const text = data.toString('utf8');
    if (text.includes('../../dist') || text.includes('../../src')) {
      throw new Error(`${spec.name} leaked a monorepo-relative import in ${name}`);
    }
  }

  if (spec.name === '@trihex/tiles') {
    const cliSrc = files.get('package/dist/cli.js').toString('utf8');
    if (!cliSrc.startsWith('#!/usr/bin/env node')) {
      throw new Error('@trihex/tiles dist/cli.js is missing #!/usr/bin/env node shebang');
    }
  }

  console.log(`✓ ${spec.name} tarball verified (${entries.length} files)`);
}

const CJS_SMOKE = `
const assert = require('node:assert');
const trihex = require('trihex');
const arrow = require('@trihex/arrow');
const deckgl = require('@trihex/deckgl');
require('@trihex/deckgl/worker');
const tiles = require('@trihex/tiles');

const cell = trihex.latLngToCell(37.7749, -122.4194, 8);
const dual = trihex.latLngToDualCell(37.7749, -122.4194, 6);

// @trihex/arrow
const field = arrow.createTriHexField('cell_id', { resolution: 8 });
assert.strictEqual(arrow.isTriHexField(field), true);
const vec = arrow.cellsToArrowVector(new BigInt64Array([cell]));
const back = arrow.arrowVectorToBigInt64Array(vec);
assert.strictEqual(back.length, 1);
assert.strictEqual(back[0], cell);

// @trihex/deckgl
assert.strictEqual(typeof deckgl.TriHexLayer, 'function');
const bin = deckgl.buildBinaryPolygons([cell, dual]);
assert.strictEqual(bin.length, 2);
assert(bin.positions.length > 0);

// @trihex/tiles
assert.strictEqual(typeof tiles.createTileServer, 'function');
assert(tiles.resolutionForZoom(5) >= 0);
const mvt = tiles.buildVectorTile(0, 0, 0, { mode: 'hexDual' });
assert(mvt instanceof Uint8Array && mvt.byteLength > 0);

console.log('✓ CommonJS consumer OK (@trihex/arrow, @trihex/deckgl, @trihex/tiles)');
`;

const ESM_SMOKE = `
import assert from 'node:assert';
import { latLngToCell, latLngToDualCell } from 'trihex';
import {
  createTriHexField,
  isTriHexField,
  cellsToArrowVector,
  arrowVectorToBigInt64Array,
} from '@trihex/arrow';
import { TriHexLayer, buildBinaryPolygons } from '@trihex/deckgl';
import '@trihex/deckgl/worker';
import { createTileServer, resolutionForZoom, buildVectorTile } from '@trihex/tiles';

const cell = latLngToCell(37.7749, -122.4194, 8);
const dual = latLngToDualCell(37.7749, -122.4194, 6);

// @trihex/arrow
const field = createTriHexField('cell_id', { resolution: 8 });
assert.strictEqual(isTriHexField(field), true);
const vec = cellsToArrowVector(new BigInt64Array([cell]));
const back = arrowVectorToBigInt64Array(vec);
assert.strictEqual(back.length, 1);
assert.strictEqual(back[0], cell);

// @trihex/deckgl
assert.strictEqual(typeof TriHexLayer, 'function');
const bin = buildBinaryPolygons([cell, dual]);
assert.strictEqual(bin.length, 2);
assert(bin.positions.length > 0);

// @trihex/tiles
assert.strictEqual(typeof createTileServer, 'function');
assert(resolutionForZoom(5) >= 0);
const mvt = buildVectorTile(0, 0, 0, { mode: 'hexDual' });
assert(mvt instanceof Uint8Array && mvt.byteLength > 0);

console.log('✓ ESM consumer OK (@trihex/arrow, @trihex/deckgl, @trihex/tiles)');
`;

function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trihex-pkgs-pack-'));
  try {
    const consumer = path.join(workDir, 'consumer');
    const consumerNm = path.join(consumer, 'node_modules');
    fs.mkdirSync(consumerNm, { recursive: true });

    // Symlink peer/runtime dependencies from root node_modules (excluding trihex & @trihex).
    const rootNm = path.join(ROOT, 'node_modules');
    for (const entry of fs.readdirSync(rootNm)) {
      if (entry === 'trihex' || entry === '@trihex' || entry === '.bin') continue;
      fs.symlinkSync(path.join(rootNm, entry), path.join(consumerNm, entry));
    }

    // Extract packed root trihex tarball.
    const rootTarball = packTarball(ROOT, workDir);
    extractTarball(readTarball(rootTarball), path.join(consumerNm, 'trihex'));

    // Pack, inspect, and extract every companion @trihex/* package.
    for (const spec of COMPANION_PACKAGES) {
      const tarball = packTarball(spec.dir, workDir);
      const files = readTarball(tarball);
      verifyCompanionTarball(spec, files);
      extractTarball(files, path.join(consumerNm, ...spec.installSubpath));
    }

    fs.writeFileSync(
      path.join(consumer, 'package.json'),
      JSON.stringify({ name: 'trihex-packages-consumer', private: true }, null, 2)
    );
    fs.writeFileSync(path.join(consumer, 'cjs-smoke.cjs'), CJS_SMOKE);
    fs.writeFileSync(path.join(consumer, 'esm-smoke.mjs'), ESM_SMOKE);

    const runNode = (args) =>
      execFileSync(process.execPath, args, {
        cwd: consumer,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
      });

    process.stdout.write(runNode(['cjs-smoke.cjs']));
    process.stdout.write(runNode(['esm-smoke.mjs']));

    const cliOut = runNode([path.join('node_modules', '@trihex', 'tiles', 'dist', 'cli.js')]);
    if (!cliOut.includes('trihex-tiles serve')) {
      throw new Error(`Unexpected CLI usage output: ${cliOut}`);
    }
    console.log('✓ @trihex/tiles CLI OK');
    console.log(`✓ companion packages pack smoke test passed on Node ${process.version}`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error(
    `✗ companion packages pack smoke test failed: ${err instanceof Error ? err.message : err}`
  );
  process.exit(1);
}

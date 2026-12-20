'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const tscBin = require.resolve('typescript/bin/tsc');

fs.rmSync(DIST, { recursive: true, force: true });

const res = spawnSync(process.execPath, [tscBin, '-p', path.join(ROOT, 'tsconfig.json')], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (res.status !== 0) process.exit(res.status ?? 1);

esbuild.buildSync({
  entryPoints: {
    index: path.join(ROOT, 'src/index.ts'),
    worker: path.join(ROOT, 'src/worker.ts'),
  },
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
fs.writeFileSync(path.join(DIST, 'esm', 'package.json'), '{"type":"module"}\n');

'use strict';

/**
 * Single source of truth for the public entry points of the `trihex` package.
 *
 *  - name: output path relative to dist/ (and dist/esm/) without extension
 *  - src:  TypeScript source file
 *  - subpath: package.json "exports" key
 *
 * Adding an entry point: append it here AND add the matching "exports" entry
 * in package.json in the same commit (test/exports.test.ts enforces the match).
 */
const ENTRY_POINTS = [
  { name: 'index', src: 'src/index.ts', subpath: '.' },
  { name: 'dispatch', src: 'src/dispatch.ts', subpath: './dispatch' },
  { name: 'raster/index', src: 'src/raster/index.ts', subpath: './raster' },
  { name: 'ogc/index', src: 'src/ogc/index.ts', subpath: './ogc' },
  { name: 'bridges/index', src: 'src/bridges/index.ts', subpath: './bridges' },
];

module.exports = { ENTRY_POINTS };

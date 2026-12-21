/**
 * Distribution integrity tests — run against the BUILT dist/ (see `npm run test:dist`).
 *
 * Guarantees:
 *  1. package.json "exports" matches scripts/entry-points.cjs and every target exists.
 *  2. CommonJS and ESM builds expose the same runtime names.
 *  3. Module singletons (defaultTopologyRegistry) are shared across entry points.
 *  4. Dependency isolation: dist/ only imports relative paths or node: builtins.
 *  5. The package declares no runtime dependencies.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const nodeRequire = createRequire(__filename);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const { ENTRY_POINTS } = nodeRequire(path.join(ROOT, 'scripts', 'entry-points.cjs')) as {
  ENTRY_POINTS: { name: string; src: string; subpath: string }[];
};

function listJsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const SPECIFIER_REGEX =
  /(?:\brequire\s*\(\s*|\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;

function importSpecifiers(file: string): string[] {
  const code = fs.readFileSync(file, 'utf8');
  const specs: string[] = [];
  for (const match of code.matchAll(SPECIFIER_REGEX)) {
    specs.push(match[2]);
  }
  return specs;
}

describe('Distribution integrity (dist/)', () => {
  it('has a built dist/ directory', () => {
    assert(
      fs.existsSync(path.join(DIST, 'index.js')),
      'dist/ is missing — run `npm run build` first (or use `npm run test:dist`)'
    );
  });

  it('exports map matches scripts/entry-points.cjs and all targets exist', () => {
    const exportKeys = Object.keys(pkg.exports).filter(
      (k) => k !== './package.json' && k !== './sql/*'
    );
    const expected = ENTRY_POINTS.map((ep) => ep.subpath);
    assert.deepStrictEqual([...exportKeys].sort(), [...expected].sort());

    for (const ep of ENTRY_POINTS) {
      const target = pkg.exports[ep.subpath];
      const runtime = target.node ?? target;
      for (const file of [target.types, runtime.import, runtime.require]) {
        assert(file, `exports["${ep.subpath}"] must declare types/import/require`);
        assert(fs.existsSync(path.join(ROOT, file)), `Missing build output: ${file}`);
      }
    }
  });

  it('CommonJS and ESM builds expose identical runtime names', async () => {
    for (const ep of ENTRY_POINTS) {
      const cjs = nodeRequire(path.join(DIST, `${ep.name}.js`));
      const esm = await import(pathToFileURL(path.join(DIST, 'esm', `${ep.name}.js`)).href);
      const cjsKeys = Object.keys(cjs)
        .filter((k) => k !== '__esModule')
        .sort();
      const esmKeys = Object.keys(esm).sort();
      assert.deepStrictEqual(esmKeys, cjsKeys, `Runtime export mismatch for "${ep.subpath}"`);
    }
  });

  it('shares a single defaultTopologyRegistry across entry points (CJS)', () => {
    const core = nodeRequire(path.join(DIST, 'index.js'));
    nodeRequire(path.join(DIST, 'dispatch.js'));
    const networkMetricPath = nodeRequire.resolve(path.join(DIST, 'network-metric.js'));
    const dispatchPath = nodeRequire.resolve(path.join(DIST, 'dispatch.js'));

    const nm = nodeRequire(networkMetricPath);
    assert.strictEqual(core.defaultTopologyRegistry, nm.defaultTopologyRegistry);

    const dispatchModule = nodeRequire.cache[dispatchPath];
    assert(dispatchModule, 'dispatch module must be in the require cache');
    const childIds = dispatchModule.children.map((m) => m.id);
    assert(
      childIds.includes(networkMetricPath),
      'dist/dispatch.js must require the shared dist/network-metric.js module'
    );
  });

  it('defines defaultTopologyRegistry exactly once in the ESM build', () => {
    const definers = listJsFiles(path.join(DIST, 'esm')).filter((f) =>
      /defaultTopologyRegistry\s*=/.test(fs.readFileSync(f, 'utf8'))
    );
    assert.strictEqual(
      definers.length,
      1,
      `Expected 1 ESM module defining defaultTopologyRegistry, found: ${definers.join(', ')}`
    );
  });

  it('only imports relative paths or node: builtins (optional peers allowed only in their entry point)', () => {
    const allowedOptionalPeers: { prefix: string; spec: string }[] = [
      { prefix: 'dist/raster/', spec: 'geotiff' },
      { prefix: 'dist/esm/raster/', spec: 'geotiff' },
      { prefix: 'dist/bridges/', spec: 'h3-js' },
      { prefix: 'dist/esm/bridges/', spec: 'h3-js' },
      { prefix: 'dist/bridges/', spec: 's2js' },
      { prefix: 'dist/esm/bridges/', spec: 's2js' },
    ];
    const offenders: string[] = [];
    for (const file of listJsFiles(DIST)) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      for (const spec of importSpecifiers(file)) {
        if (spec.startsWith('.') || spec.startsWith('node:')) continue;
        const allowed = allowedOptionalPeers.some(
          (rule) => rel.startsWith(rule.prefix) && spec === rule.spec
        );
        if (!allowed) {
          offenders.push(`${rel} → "${spec}"`);
        }
      }
    }
    assert.deepStrictEqual(
      offenders,
      [],
      `Disallowed external imports found:\n${offenders.join('\n')}`
    );
  });

  it('declares no runtime dependencies', () => {
    const deps = pkg.dependencies ?? {};
    assert.deepStrictEqual(deps, {}, 'trihex must keep an empty "dependencies" field');
  });
});

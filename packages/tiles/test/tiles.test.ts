import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createTileServer } from '../src/server';
import { buildVectorTile, tileToBBox } from '../src/tile-builder';
import { resolutionForZoom } from '../src/zoom';

function httpGet(url: string): Promise<{ status: number; body: Buffer; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), headers: res.headers }));
      })
      .on('error', reject);
  });
}

describe('@trihex/tiles', () => {
  it('selects monotonically non-decreasing resolutions for zoom levels', () => {
    let prev = -1;
    for (let z = 0; z <= 18; z++) {
      const r = resolutionForZoom(z);
      assert(r >= prev && r <= 15, `non-monotonic resolution at z=${z}: ${r} < ${prev}`);
      prev = r;
    }
  });

  it('computes accurate slippy-tile bounding boxes', () => {
    const world = tileToBBox(0, 0, 0);
    assert.strictEqual(world[0], -180);
    assert.strictEqual(world[2], 180);
    assert(world[1] < -85 && world[3] > 85);

    const child = tileToBBox(1, 0, 0);
    assert.strictEqual(child[0], -180);
    assert.strictEqual(child[2], 0);
    assert(Math.abs(child[1]) < 1e-9);
    assert.throws(() => tileToBBox(2, 99, 0), RangeError);
  });

  it('encodes non-empty Protobuf MVT bytes for primal and dual tiles', () => {
    const dualPbf = buildVectorTile(2, 2, 1, { mode: 'hexDual' });
    assert(dualPbf.byteLength > 20, `expected non-empty MVT, got ${dualPbf.byteLength} bytes`);

    const primalPbf = buildVectorTile(2, 2, 1, { mode: 'triangle' });
    assert(primalPbf.byteLength > 20);
  });

  it('serves /health, /tilejson.json, and /{z}/{x}/{y}.mvt over HTTP', async () => {
    const server = createTileServer({ mode: 'hexDual', maxZoom: 6 });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const health = await httpGet(`http://127.0.0.1:${port}/health`);
      assert.strictEqual(health.status, 200);

      const tj = await httpGet(`http://127.0.0.1:${port}/tilejson.json`);
      assert.strictEqual(tj.status, 200);
      const meta = JSON.parse(tj.body.toString('utf8'));
      assert.strictEqual(meta.tilejson, '3.0.0');

      const tile = await httpGet(`http://127.0.0.1:${port}/2/2/1.mvt`);
      assert.strictEqual(tile.status, 200);
      assert.strictEqual(tile.headers['content-type'], 'application/vnd.mapbox-vector-tile');
      assert(tile.body.byteLength > 20);

      const bad = await httpGet(`http://127.0.0.1:${port}/99/0/0.mvt`);
      assert.strictEqual(bad.status, 400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

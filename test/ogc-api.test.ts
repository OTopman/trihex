import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { cellToZoneId, latLngToCell } from '../src/index';
import { createOgcServer } from '../src/ogc';

function getJson(url: string): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
          });
        });
      })
      .on('error', reject);
  });
}

describe('trihex/ogc (OGC API - DGGS reference server)', () => {
  it('serves landing, DGGRS definition, zones (json/geojson), zone detail, and data endpoints', async () => {
    const server = createOgcServer({
      dataProvider: (zoneId) => ({ zoneId, demand: 42 }),
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      const landing = await getJson(`${base}/dggs`);
      assert.strictEqual(landing.status, 200);
      assert.strictEqual((landing.body.dggrs as unknown[]).length, 1);

      const dggrs = await getJson(`${base}/dggs/trihex`);
      assert.strictEqual(dggrs.status, 200);
      assert.strictEqual(dggrs.body.id, 'trihex');
      assert.strictEqual(dggrs.body.refinementRatio, 4);

      const zones = await getJson(`${base}/dggs/trihex/zones?bbox=3.2,6.4,3.5,6.6&zone-level=7`);
      assert.strictEqual(zones.status, 200);
      assert((zones.body.count as number) > 0);

      const geo = await getJson(
        `${base}/dggs/trihex/zones?bbox=3.2,6.4,3.5,6.6&zone-level=7&mode=hexDual&f=geojson`
      );
      assert.strictEqual(geo.status, 200);
      assert.strictEqual(geo.body.type, 'FeatureCollection');

      const zId = cellToZoneId(latLngToCell(6.5244, 3.3792, 7));
      const detail = await getJson(`${base}/dggs/trihex/zones/${zId}`);
      assert.strictEqual(detail.status, 200);
      assert.strictEqual(detail.body.id, zId);
      assert.strictEqual((detail.body.topology as { neighbors: string[] }).neighbors.length, 3);

      const data = await getJson(`${base}/dggs/trihex/zones/${zId}/data`);
      assert.strictEqual(data.status, 200);
      assert.strictEqual((data.body.data as { demand: number }).demand, 42);

      const badLevel = await getJson(`${base}/dggs/trihex/zones?zone-level=99`);
      assert.strictEqual(badLevel.status, 400);
      const badZone = await getJson(`${base}/dggs/trihex/zones/NOPE`);
      assert.strictEqual(badZone.status, 400);
      const notFound = await getJson(`${base}/unknown`);
      assert.strictEqual(notFound.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

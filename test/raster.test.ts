import assert from 'node:assert';
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff';
import { rasterToCells, zonalStats } from '../src/analytics';
import { fromGeoTIFF } from '../src/raster';

describe('trihex/raster (GeoTIFF adapter)', () => {
  it('reads an in-memory GeoTIFF into a synchronous RasterSource and preserves geotransform', async () => {
    // 4x4 grid covering [3.0, 3.4] x [6.4, 6.8]
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const buffer = await writeArrayBuffer(values, {
      width: 4,
      height: 4,
      GeographicTypeGeoKey: 4326,
      ModelTiepoint: [0, 0, 0, 3.0, 6.8, 0],
      ModelPixelScale: [0.1, 0.1, 0],
    });
    const tiff = await fromArrayBuffer(buffer);
    const raster = await fromGeoTIFF(tiff);

    assert.strictEqual(raster.width, 4);
    assert.strictEqual(raster.height, 4);
    assert.deepStrictEqual(raster.geoTransform, [3.0, 0.1, 0, 6.8, 0, -0.1]);
    assert.strictEqual(raster.read(0, 0), 1);
    assert.strictEqual(raster.read(3, 3), 16);

    const cells = rasterToCells(raster, 6, { agg: 'sum' });
    const stats = zonalStats(Array.from(cells.keys()), raster);
    assert.strictEqual(stats.count, 16);
    assert.strictEqual(stats.sum, 136);
    assert.strictEqual(stats.min, 1);
    assert.strictEqual(stats.max, 16);
  });

  it('supports bbox windowing and explicit noData overrides', async () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const buffer = await writeArrayBuffer(values, {
      width: 4,
      height: 4,
      GeographicTypeGeoKey: 4326,
      ModelTiepoint: [0, 0, 0, 3.0, 6.8, 0],
      ModelPixelScale: [0.1, 0.1, 0],
    });
    const tiff = await fromArrayBuffer(buffer);
    const sub = await fromGeoTIFF(tiff, {
      bbox: [3.1, 6.5, 3.3, 6.7],
      noData: 7,
    });

    assert.strictEqual(sub.width, 2);
    assert.strictEqual(sub.height, 2);
    assert.strictEqual(sub.noData, 7);
    assert.strictEqual(sub.read(0, 0), 6);
    assert.strictEqual(sub.read(1, 0), 7);
    assert.strictEqual(sub.read(0, 1), 10);
    assert.strictEqual(sub.read(1, 1), 11);

    await assert.rejects(() => fromGeoTIFF(tiff, { bbox: [179, -1, -179, 1] }), RangeError);
  });
});

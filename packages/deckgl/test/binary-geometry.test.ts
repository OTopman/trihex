import assert from 'node:assert';
import { getPentagonCells, latLngToCell, latLngToDualCell } from 'trihex';
import {
  BoundaryLRUCache,
  buildBinaryPolygons,
  unwrapAntimeridianRing,
} from '../src/binary-geometry';

describe('@trihex/deckgl binary geometry', () => {
  it('packs primal triangles, hexagons, and pentagons into flat typed arrays', () => {
    const tri = latLngToCell(6.5244, 3.3792, 6);
    const triData = buildBinaryPolygons([tri], {
      getFillColor: () => [255, 0, 128, 200],
      getElevation: () => 500,
    });
    assert.strictEqual(triData.length, 1);
    assert.deepStrictEqual(Array.from(triData.startIndices), [0, 4]);
    assert.strictEqual(triData.positions.length, 8);
    assert.strictEqual(triData.fillColors!.length, 16);
    assert.strictEqual(triData.fillColors![0], 255);
    assert.strictEqual(triData.elevations![0], 500);
    assert.deepStrictEqual(triData.cellIds, [tri]);

    const hex = latLngToDualCell(37.7749, -122.4194, 6);
    const pent = getPentagonCells(6)[0];
    const dualData = buildBinaryPolygons([hex, pent]);
    assert.strictEqual(dualData.length, 2);
    // Hexagon = 6 + 1 = 7 vertices, Pentagon = 5 + 1 = 6 vertices
    assert.deepStrictEqual(Array.from(dualData.startIndices), [0, 7, 13]);
    assert.strictEqual(dualData.positions.length, 26);
  });

  it('unwraps antimeridian-crossing cells without tearing across 360 degrees', () => {
    const wrapCell = latLngToDualCell(0, 180, 4);
    const binary = buildBinaryPolygons([wrapCell]);
    const lngs: number[] = [];
    for (let i = 0; i < binary.positions.length; i += 2) {
      lngs.push(binary.positions[i]);
    }
    const span = Math.max(...lngs) - Math.min(...lngs);
    assert(span < 30, `expected unwrapped longitude span < 30°, got ${span}°`);

    const ring = unwrapAntimeridianRing([
      { lat: 0, lng: 179 },
      { lat: 1, lng: -179 },
      { lat: -1, lng: -179 },
    ]);
    assert(Math.abs(ring[2] - 181) < 1e-12);
  });

  it('enforces LRU cache eviction and supports record accessors', () => {
    const cache = new BoundaryLRUCache(2);
    const c1 = latLngToCell(0, 0, 5);
    const c2 = latLngToCell(10, 10, 5);
    const c3 = latLngToCell(20, 20, 5);

    buildBinaryPolygons([{ id: c1 }, { id: c2 }], { getCell: (d) => d.id, cache });
    assert.strictEqual(cache.size, 2);
    // Touch c1 so c2 becomes oldest
    assert(cache.get(c1) !== undefined);
    buildBinaryPolygons([c3], { cache });
    assert.strictEqual(cache.size, 2);
    assert(cache.get(c1) !== undefined);
    assert.strictEqual(cache.get(c2), undefined);
    assert(cache.get(c3) !== undefined);
  });
});

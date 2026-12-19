import assert from 'node:assert';
import {
  BBox,
  bboxToCells,
  bigInt64ArrayToCells,
  cellArea,
  cellDisk,
  cellsToBBox,
  cellsToBigInt64Array,
  cellsToCentroid,
  cellToBBox,
  cellToBoundary,
  cellToChildren,
  cellToLatLng,
  geoToVector3D,
  getHexDualBoundary,
  latLngToCell,
  latLngToDualCell,
  slerp,
  TriHex,
  vector3DToGeo,
} from '../src/index';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inLngRange(lng: number, minLng: number, maxLng: number, eps = 1e-9): boolean {
  if (minLng <= maxLng) {
    return lng >= minLng - eps && lng <= maxLng + eps;
  }
  // Wrapping bbox (RFC 7946 §5.2)
  return lng >= minLng - eps || lng <= maxLng + eps;
}

function inBBox(lat: number, lng: number, bbox: BBox, eps = 1e-9): boolean {
  return lat >= bbox[1] - eps && lat <= bbox[3] + eps && inLngRange(lng, bbox[0], bbox[2], eps);
}

function bboxWidth(bbox: BBox): number {
  return bbox[0] <= bbox[2] ? bbox[2] - bbox[0] : bbox[2] + 360 - bbox[0];
}

describe('Track 0: Bounds, centroids and typed-array helpers', () => {
  it('cellToBBox contains every great-circle edge sample for 500 random primal and dual cells', () => {
    const rand = mulberry32(0xb0075);
    const samples = 64;

    for (let i = 0; i < 500; i++) {
      const lat = (Math.asin(rand() * 2 - 1) * 180) / Math.PI;
      const lng = (rand() * 2 - 1) * 180;
      const res = 1 + Math.floor(rand() * 9);
      const isDual = i % 2 === 1;
      const id = isDual ? latLngToDualCell(lat, lng, res) : latLngToCell(lat, lng, res);
      const boundary = isDual ? getHexDualBoundary(id) : cellToBoundary(id);
      const bbox = cellToBBox(id);

      assert(bbox[1] >= -90 && bbox[3] <= 90 && bbox[1] <= bbox[3], `invalid lat range: ${bbox}`);
      for (let e = 0; e < boundary.length; e++) {
        const a = geoToVector3D(boundary[e].lat, boundary[e].lng);
        const b = geoToVector3D(
          boundary[(e + 1) % boundary.length].lat,
          boundary[(e + 1) % boundary.length].lng
        );
        for (let s = 0; s <= samples; s++) {
          const g = vector3DToGeo(slerp(a, b, s / samples));
          assert(
            inBBox(g.lat, g.lng, bbox, 1e-8),
            `edge sample (${g.lat}, ${g.lng}) outside bbox [${bbox}] for cell 0x${id.toString(16)}`
          );
        }
      }
    }
  });

  it('captures great-circle latitude bulge above vertex latitudes', () => {
    // At high latitudes, great-circle edges bow strongly poleward between their endpoints.
    // The res-0 icosahedron face containing (40, -150) has vertices up to ~58.28° but an edge reaching 60°.
    const id = latLngToCell(40, -150, 0);
    const bbox = cellToBBox(id);
    const maxVertexLat = Math.max(...cellToBoundary(id).map((c) => c.lat));
    assert(
      bbox[3] > maxVertexLat + 1.0,
      `expected >1° great-circle bulge beyond max vertex latitude ${maxVertexLat}, got bbox maxLat ${bbox[3]}`
    );
  });

  it('wraps antimeridian-crossing single cell and cell sets (minLng > maxLng)', () => {
    // Single dual cell centered right on the antimeridian always straddles ±180°.
    const straddle = latLngToDualCell(0, 180, 4);
    const singleBox = cellToBBox(straddle);
    assert(singleBox[0] > singleBox[2], `expected wrapping bbox, got [${singleBox}]`);
    assert(bboxWidth(singleBox) < 20, `unexpectedly wide bbox: ${bboxWidth(singleBox)}°`);

    // Disk around (10, 179.9) at res 6 must wrap tightly across ±180°.
    const disk = cellDisk(latLngToCell(10, 179.9, 6), 2);
    const diskBox = cellsToBBox(disk);
    assert(diskBox[0] > diskBox[2], `expected wrapping disk bbox, got [${diskBox}]`);
    assert(bboxWidth(diskBox) < 10, `expected width < 10°, got ${bboxWidth(diskBox)}°`);
  });

  it('produces non-wrapping bbox for normal clusters and contains all vertices', () => {
    const disk = cellDisk(latLngToCell(6.5244, 3.3792, 8), 2);
    const bbox = cellsToBBox(disk);
    assert(bbox[0] < bbox[2], `expected non-wrapping bbox, got [${bbox}]`);
    for (const id of disk) {
      for (const v of cellToBoundary(id)) {
        assert(inBBox(v.lat, v.lng, bbox), `vertex (${v.lat}, ${v.lng}) outside [${bbox}]`);
      }
    }
  });

  it('extends longitude to [-180, 180] for cells containing either pole', () => {
    const north = cellToBBox(latLngToDualCell(90, 0, 4));
    assert.deepStrictEqual([north[0], north[2], north[3]], [-180, 180, 90]);

    const south = cellToBBox(latLngToDualCell(-90, 0, 4));
    assert.deepStrictEqual([south[0], south[1], south[2]], [-180, -90, 180]);

    const mixedNorth = cellsToBBox([latLngToDualCell(90, 0, 4), latLngToDualCell(75, 10, 4)]);
    assert.deepStrictEqual([mixedNorth[0], mixedNorth[2], mixedNorth[3]], [-180, 180, 90]);
  });

  it('computes area-weighted centroid and rejects undefined (antipodal) centroids', () => {
    const parent = latLngToCell(37.7749, -122.4194, 5);
    const children = cellToChildren(parent);
    const centroid = cellsToCentroid(children);

    // Reference: area-weighted average of child centers
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const c of children) {
      const w = cellArea(c, 'rads2');
      const v = geoToVector3D(cellToLatLng(c).lat, cellToLatLng(c).lng);
      sx += w * v[0];
      sy += w * v[1];
      sz += w * v[2];
    }
    const len = Math.hypot(sx, sy, sz);
    const cv = geoToVector3D(centroid.lat, centroid.lng);
    const diff = Math.hypot(cv[0] - sx / len, cv[1] - sy / len, cv[2] - sz / len);
    assert(diff < 1e-12, `centroid mismatch: ${diff}`);

    // Should lie within 1% of the edge length of the parent center.
    const pv = geoToVector3D(cellToLatLng(parent).lat, cellToLatLng(parent).lng);
    const angleToParent = Math.hypot(cv[0] - pv[0], cv[1] - pv[1], cv[2] - pv[2]);
    const approxEdgeRad = Math.acos(1 / Math.sqrt(5)) / 2 ** 5;
    assert(angleToParent < 0.01 * approxEdgeRad, `centroid too far from parent: ${angleToParent}`);

    // Antipodal pair with equal weights cancels to zero vector → RangeError.
    const a = latLngToCell(20, 30, 5);
    const b = latLngToCell(-20, -150, 5);
    assert.throws(() => cellsToCentroid([a, b], { weights: [1, 1] }), RangeError);
    assert.throws(() => cellsToCentroid([]), RangeError);
    assert.throws(() => cellsToCentroid([a], { weights: [1, 2] }), RangeError);
    assert.throws(() => cellsToCentroid([a], { weights: [-1] }), RangeError);
  });

  it('bboxToCells covers normal and antimeridian-wrapping boxes', () => {
    const box: BBox = [3.2, 6.4, 3.6, 6.7];
    const cells = bboxToCells(box, 8);
    assert(cells.length > 0, 'expected non-empty coverage');
    for (const id of cells) {
      assert.strictEqual(TriHex.getCellResolution(id), 8);
      // Every cell's bbox must overlap the requested bbox in latitude.
      const cb = cellToBBox(id);
      assert(cb[3] >= box[1] - 1e-9 && cb[1] <= box[3] + 1e-9);
    }

    // Spot-check interior grid points: their enclosing cell must be returned.
    const set = new Set(cells);
    for (let lat = 6.45; lat <= 6.65; lat += 0.05) {
      for (let lng = 3.25; lng <= 3.55; lng += 0.05) {
        assert(
          set.has(latLngToCell(lat, lng, 8)),
          `missing cell for interior point (${lat}, ${lng})`
        );
      }
    }

    // Wrapping box across ±180°.
    const wrap: BBox = [179.5, -1, -179.5, 1];
    const wrapCells = bboxToCells(wrap, 7);
    const wrapSet = new Set(wrapCells);
    assert(wrapSet.has(latLngToCell(0, 179.9, 7)), 'missing eastern cell');
    assert(wrapSet.has(latLngToCell(0, -179.9, 7)), 'missing western cell');
    assert.strictEqual(wrapCells.length, wrapSet.size, 'expected deduplicated result');

    assert.throws(() => bboxToCells([0, 10, 1, 5], 4), RangeError);
  });

  it('validates and round-trips BigInt64Array conversions', () => {
    const cells = [latLngToCell(0, 0, 5), latLngToDualCell(37.7, -122.4, 6)];
    const arr = cellsToBigInt64Array(cells);
    assert(arr instanceof BigInt64Array);
    assert.strictEqual(arr.length, 2);
    assert.deepStrictEqual(bigInt64ArrayToCells(arr), cells);

    assert.throws(() => cellsToBigInt64Array([-1n]));
    assert.throws(() => bigInt64ArrayToCells(new BigInt64Array([-1n])));
    assert.throws(() => bigInt64ArrayToCells([1n] as unknown as BigInt64Array), TypeError);
  });

  it('rejects empty and heterogeneous inputs to cellsToBBox', () => {
    assert.throws(() => cellsToBBox([]), RangeError);
    assert.throws(() => cellsToBBox([latLngToCell(0, 0, 5), latLngToDualCell(0, 0, 5)]), TypeError);
  });

  it('exposes all new helpers on the TriHex static class', () => {
    const id = latLngToCell(6.5244, 3.3792, 8);
    assert.deepStrictEqual(TriHex.cellToBBox(id), cellToBBox(id));
    assert.deepStrictEqual(TriHex.cellsToBBox([id]), cellsToBBox([id]));
    assert.deepStrictEqual(TriHex.cellsToCentroid([id]), cellsToCentroid([id]));
    assert.deepStrictEqual(
      TriHex.bboxToCells([3.2, 6.4, 3.5, 6.6], 8),
      bboxToCells([3.2, 6.4, 3.5, 6.6], 8)
    );
    assert.deepStrictEqual(TriHex.cellsToBigInt64Array([id]), cellsToBigInt64Array([id]));
    assert.deepStrictEqual(
      TriHex.bigInt64ArrayToCells(cellsToBigInt64Array([id])),
      bigInt64ArrayToCells(cellsToBigInt64Array([id]))
    );
  });
});

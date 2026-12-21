import assert from 'node:assert';
import {
  cellContains,
  cellDisjoint,
  cellEquals,
  cellIntersects,
  cellSetContains,
  cellSetContainsCell,
  cellSetsIntersect,
  cellToChildren,
  cellTouches,
  cellToZoneId,
  cellToZoneURI,
  cellWithin,
  compactCells,
  getCellNeighbors,
  getHexNeighbors,
  latLngToCell,
  latLngToDualCell,
  TriHex,
  zoneIdToCell,
  zoneURIToCell,
} from '../src/index';

describe('Track 5: Topology predicates & OGC zone identifiers', () => {
  describe('Primal and dual topology predicates', () => {
    it('evaluates exact hierarchical containment, equality, and disjointness for primal cells', () => {
      const parent = latLngToCell(6.5244, 3.3792, 6);
      const children = cellToChildren(parent);
      const grandChild = cellToChildren(children[0])[0];
      const distant = latLngToCell(51.5074, -0.1278, 6);

      assert.strictEqual(cellEquals(parent, parent), true);
      assert.strictEqual(cellEquals(parent, children[0]), false);
      assert.strictEqual(cellContains(parent, parent), true);
      assert.strictEqual(cellContains(parent, children[0]), true);
      assert.strictEqual(cellContains(parent, grandChild), true);
      assert.strictEqual(cellContains(children[0], parent), false);
      assert.strictEqual(cellWithin(grandChild, parent), true);
      assert.strictEqual(cellIntersects(parent, grandChild), true);
      assert.strictEqual(cellIntersects(children[0], children[1]), false);
      assert.strictEqual(cellDisjoint(parent, distant), true);
    });

    it('detects edge/vertex touches for primal and dual cells (same-res and cross-res)', () => {
      const a = latLngToCell(6.5244, 3.3792, 6);
      const nb = getCellNeighbors(a)[0];
      const far = latLngToCell(51.5074, -0.1278, 6);

      assert.strictEqual(cellTouches(a, nb), true);
      assert.strictEqual(cellTouches(nb, a), true);
      assert.strictEqual(cellDisjoint(a, nb), false);
      assert.strictEqual(cellTouches(a, a), false);
      assert.strictEqual(cellTouches(a, far), false);

      // Cross-resolution primal touch: child of nb adjacent to a touches a
      const nbChildren = cellToChildren(nb);
      assert(
        nbChildren.some((c) => cellTouches(a, c)),
        'expected at least one child of nb to touch a'
      );

      // Dual same-res predicates
      const da = latLngToDualCell(37.7749, -122.4194, 6);
      const dnb = getHexNeighbors(da)[0];
      const dfar = latLngToDualCell(-33.8688, 151.2093, 6);
      assert.strictEqual(cellContains(da, da), true);
      assert.strictEqual(cellContains(da, dnb), false);
      assert.strictEqual(cellTouches(da, dnb), true);
      assert.strictEqual(cellDisjoint(da, dfar), true);

      // Cross-res dual and mixed primal/dual rejected
      assert.throws(() => cellContains(da, latLngToDualCell(37.7749, -122.4194, 7)), RangeError);
      assert.throws(() => cellIntersects(a, da), TypeError);
    });

    it('evaluates compacted mixed-resolution set predicates without expanding', () => {
      const parent = latLngToCell(6.5244, 3.3792, 6);
      const children = cellToChildren(parent);
      const compacted = compactCells(children); // [parent]
      const grandChildren = cellToChildren(children[0]);
      const distant = latLngToCell(51.5074, -0.1278, 6);

      assert.strictEqual(cellSetContainsCell(compacted, grandChildren[0]), true);
      assert.strictEqual(cellSetContainsCell(compacted, distant), false);
      assert.strictEqual(cellSetContains(compacted, grandChildren), true);
      assert.strictEqual(cellSetContains(grandChildren, compacted), false);
      assert.strictEqual(cellSetsIntersect(compacted, grandChildren), true);
      assert.strictEqual(cellSetsIntersect(compacted, [distant]), false);
      assert.strictEqual(cellSetsIntersect([], grandChildren), false);
      assert.strictEqual(cellSetContains([], []), true);
    });
  });

  describe('OGC textual zone IDs & URIs', () => {
    it('round-trips primal and dual zone IDs and URIs', () => {
      const primal = latLngToCell(6.5244, 3.3792, 9);
      const pZone = cellToZoneId(primal);
      assert(/^T-\d{1,2}-9-[0-9a-f]+$/.test(pZone), `unexpected primal zoneId: ${pZone}`);
      assert.strictEqual(zoneIdToCell(pZone), primal);
      const pUri = cellToZoneURI(primal);
      assert(pUri.startsWith(TriHex.ZONE_URI_PREFIX));
      assert.strictEqual(zoneURIToCell(pUri), primal);

      const dual = latLngToDualCell(37.7749, -122.4194, 6);
      const dZone = cellToZoneId(dual);
      assert(/^H-\d{1,2}-6-\d+-\d+$/.test(dZone), `unexpected dual zoneId: ${dZone}`);
      assert.strictEqual(zoneIdToCell(dZone), dual);
      assert.strictEqual(zoneURIToCell(cellToZoneURI(dual)), dual);

      assert.throws(() => zoneIdToCell('INVALID-ID'));
      assert.throws(() => zoneIdToCell(''), TypeError);
      assert.throws(() => zoneURIToCell('http://example.com/bad'));
    });
  });

  it('exposes predicates and zone IDs statically on TriHex', () => {
    assert.strictEqual(typeof TriHex.cellEquals, 'function');
    assert.strictEqual(typeof TriHex.cellContains, 'function');
    assert.strictEqual(typeof TriHex.cellWithin, 'function');
    assert.strictEqual(typeof TriHex.cellIntersects, 'function');
    assert.strictEqual(typeof TriHex.cellTouches, 'function');
    assert.strictEqual(typeof TriHex.cellDisjoint, 'function');
    assert.strictEqual(typeof TriHex.cellSetsIntersect, 'function');
    assert.strictEqual(typeof TriHex.cellSetContainsCell, 'function');
    assert.strictEqual(typeof TriHex.cellSetContains, 'function');
    assert.strictEqual(typeof TriHex.cellToZoneId, 'function');
    assert.strictEqual(typeof TriHex.zoneIdToCell, 'function');
    assert.strictEqual(typeof TriHex.cellToZoneURI, 'function');
    assert.strictEqual(typeof TriHex.zoneURIToCell, 'function');
  });
});

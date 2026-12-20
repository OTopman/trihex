import * as h3 from 'h3-js';
import assert from 'node:assert';
import { s2 } from 's2js';
import { h3ToTriHex, resolutionMatch, s2ToTriHex, triHexToH3, triHexToS2 } from '../src/bridges';
import { cellToLatLng, latLngToCell } from '../src/index';

describe('trihex/bridges (H3 & S2 optional-peer conversions)', () => {
  it('matches H3 and S2 resolutions by average cell area', () => {
    const h3Match = resolutionMatch('h3', 7, 'triangle');
    assert(h3Match >= 0 && h3Match <= 15);
    assert(resolutionMatch('h3', 9) > h3Match);

    const s2Match = resolutionMatch('s2', 10, 'triangle');
    assert(s2Match >= 0 && s2Match <= 15);
    assert(resolutionMatch('s2', 14) > s2Match);

    assert.throws(() => resolutionMatch('h3', 99), RangeError);
    assert.throws(() => resolutionMatch('s2', 31), RangeError);
  });

  it('converts between Uber H3 and TriHex in center and cover modes', async () => {
    const h3Cell = h3.latLngToCell(6.5244, 3.3792, 6);
    const triRes = resolutionMatch('h3', 6, 'triangle');

    const centerHit = await h3ToTriHex(h3Cell, triRes, { method: 'center' });
    assert.strictEqual(centerHit.length, 1);

    const covered = await h3ToTriHex(h3Cell, triRes + 1, { method: 'cover' });
    assert(covered.length >= 1);

    const backCenter = await triHexToH3(centerHit[0], 6, { method: 'center' });
    assert.strictEqual(backCenter.length, 1);
    assert.strictEqual(h3.isValidCell(backCenter[0]), true);

    const backCover = await triHexToH3(centerHit[0], 7, { method: 'cover' });
    assert(backCover.length >= 1);

    // Dual output mode
    const dualHit = await h3ToTriHex(h3Cell, triRes, { method: 'center', mode: 'hexDual' });
    assert.strictEqual(dualHit.length, 1);
  });

  it('converts between Google S2 and TriHex in center and cover modes', async () => {
    const leaf = s2.cellid.fromLatLng(s2.LatLng.fromDegrees(51.5074, -0.1278));
    const s2Token = s2.cellid.toToken(s2.cellid.parent(leaf, 9));
    const triRes = resolutionMatch('s2', 9, 'triangle');

    const centerHit = await s2ToTriHex(s2Token, triRes, { method: 'center' });
    assert.strictEqual(centerHit.length, 1);

    const covered = await s2ToTriHex(s2Token, triRes + 1, { method: 'cover' });
    assert(covered.length >= 1);

    const triCell = latLngToCell(51.5074, -0.1278, triRes);
    const s2Center = await triHexToS2(triCell, 9, { method: 'center' });
    assert.strictEqual(s2Center.length, 1);
    assert.strictEqual(s2.cellid.valid(s2.cellid.fromToken(s2Center[0])), true);

    const s2Cover = await triHexToS2(triCell, 10, { method: 'cover' });
    assert(s2Cover.length >= 1);
    const c = cellToLatLng(triCell);
    assert(Number.isFinite(c.lat) && Number.isFinite(c.lng));
  });
});

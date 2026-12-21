import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type { DistortionReport } from '../scripts/distortion';

const DISTORTION_PATH = path.resolve(__dirname, '..', 'docs', 'spec', 'distortion.json');

describe('Specification v2 distortion metrics', () => {
  it('docs/spec/distortion.json exists and satisfies structural and geometric invariants', () => {
    assert(
      fs.existsSync(DISTORTION_PATH),
      'docs/spec/distortion.json missing — run `npm run spec:distortion`'
    );
    const report = JSON.parse(fs.readFileSync(DISTORTION_PATH, 'utf8')) as DistortionReport;
    assert(Array.isArray(report.primal) && report.primal.length >= 10);
    assert(Array.isArray(report.dual) && report.dual.length >= 8);

    assert.strictEqual(report.primal[0].globalCellCount, 20);
    assert.strictEqual(report.dual[0].globalCellCount, 12);

    for (const row of [...report.primal, ...report.dual]) {
      assert(
        row.minAreaKm2 > 0 && row.minAreaKm2 <= row.meanAreaKm2 && row.meanAreaKm2 <= row.maxAreaKm2
      );
      assert(row.maxMinRatio >= 1.0);
      assert(row.cvPercent >= 0);
    }
  });
});

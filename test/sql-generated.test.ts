/**
 * Verifies that committed sql/postgres/ files match scripts/sql/generate-postgres.ts.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { generatePostgresSql } from '../scripts/sql/generate-postgres';

const OUT_DIR = path.resolve(__dirname, '..', 'sql', 'postgres');

describe('Generated PostgreSQL SQL freshness', () => {
  it('sql/postgres/ matches scripts/sql/generate-postgres.ts output', () => {
    const expected = generatePostgresSql();
    for (const [file, content] of Object.entries(expected)) {
      const fullPath = path.join(OUT_DIR, file);
      assert(fs.existsSync(fullPath), `Missing generated file sql/postgres/${file}`);
      const actual = fs.readFileSync(fullPath, 'utf8');
      assert.strictEqual(
        actual,
        content,
        `sql/postgres/${file} is out of date — run \`npm run sql:generate\``
      );
    }
  });
});

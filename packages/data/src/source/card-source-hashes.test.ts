import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { catalogDataPath } from '@daoyuan/data/paths';

// Exact card sources are historical rebuild inputs, so their committed bytes
// never change. The digests were recorded when these sources moved out of the
// Wiki series directories.
const recordedDigests = Object.entries(JSON.parse(fs.readFileSync(
  catalogDataPath('data', 'cards', 'source-sha256.json'),
  'utf8',
)) as Record<string, string>);

describe('exact card sources', () => {
  it('records at least one digest', () => {
    expect(recordedDigests.length).toBeGreaterThan(0);
  });

  it.each(recordedDigests)('keeps the recorded bytes of %s', (coreVersion, digest) => {
    const bytes = fs.readFileSync(catalogDataPath('data', 'cards', coreVersion, 'source.json'));

    expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest);
  });
});

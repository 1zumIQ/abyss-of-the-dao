import { readFileSync } from 'node:fs';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { getOpeningBuiltinData } from '@daoyuan/card-data/opening';
import { extractOpeningSourceData } from './extract';
import { describe, expect, it } from 'vitest';

describe('generated opening projections', () => {
  it.each(OPENING_CORE_VERSIONS)('reconstructs all keyed literal data from %s without evaluating the source', (version) => {
    const raw: unknown = JSON.parse(readFileSync(catalogDataCardSourcePath(version), 'utf8'));
    expect(getOpeningBuiltinData(version)).toEqual(extractOpeningSourceData(raw));
  });
});

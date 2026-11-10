import { describe, expect, it } from 'vitest';

import { parseWikiDatasetSourceConfig } from './config';

describe('Wiki Dataset source switch', () => {
  it('reads the generated catalog unless kv is selected', () => {
    expect(parseWikiDatasetSourceConfig({})).toEqual({ source: 'assets', invalidVariables: [] });
    expect(parseWikiDatasetSourceConfig({ DAOYUAN_WIKI_DATASET_SOURCE: 'assets' }).source).toBe('assets');
    expect(parseWikiDatasetSourceConfig({ DAOYUAN_WIKI_DATASET_SOURCE: 'kv' }).source).toBe('kv');
  });

  it('reports an unknown value instead of choosing a source', () => {
    expect(parseWikiDatasetSourceConfig({ DAOYUAN_WIKI_DATASET_SOURCE: 'kv ' })).toEqual({
      source: null,
      invalidVariables: ['DAOYUAN_WIKI_DATASET_SOURCE'],
    });
  });
});

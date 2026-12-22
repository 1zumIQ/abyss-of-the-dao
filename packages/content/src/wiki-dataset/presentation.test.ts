import { describe, expect, it } from 'vitest';

import { distinctWikiEntryKeywords } from '@daoyuan/content/wiki-dataset/presentation';

describe('Workshop entry presentation', () => {
  it('keeps only keywords that the title and aliases do not already say', () => {
    expect(distinctWikiEntryKeywords({
      title: 'Moon Gate',
      aliases: ['Gate'],
      keywords: ['moon gate', 'Gate', 'portal'],
    })).toEqual(['portal']);
  });
});

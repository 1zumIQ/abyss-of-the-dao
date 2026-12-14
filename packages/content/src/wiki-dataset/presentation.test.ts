import { describe, expect, it } from 'vitest';

import {
  distinctWikiEntryKeywords,
  wikiEntryImageLabels,
} from '@daoyuan/content/wiki-dataset/presentation';

describe('Workshop entry presentation', () => {
  it('keeps only keywords that the title and aliases do not already say', () => {
    expect(distinctWikiEntryKeywords({
      title: 'Moon Gate',
      aliases: ['Gate'],
      keywords: ['moon gate', 'Gate', 'portal'],
    })).toEqual(['portal']);
  });

  it('labels images by theme, and by number where themes repeat', () => {
    expect(wikiEntryImageLabels([{ theme: 'night' }, { theme: 'day' }])).toEqual(['night', 'day']);
    expect(wikiEntryImageLabels([{ theme: 'default' }, { theme: 'default' }])).toEqual(['1', '2']);
    expect(wikiEntryImageLabels([{ theme: 'default' }])).toEqual(['default']);
    expect(wikiEntryImageLabels([{ theme: 'night' }, { theme: 'day' }, { theme: 'night' }]))
      .toEqual(['night 1', 'day', 'night 2']);
  });
});

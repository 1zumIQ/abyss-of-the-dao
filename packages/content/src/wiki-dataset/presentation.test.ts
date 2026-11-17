import { describe, expect, it } from 'vitest';

import {
  distinctWikiEntryKeywords,
  wikiEntryBodyWithoutTitleHeadings,
  wikiEntryImageLabels,
} from '@daoyuan/content/wiki-dataset/presentation';

describe('Workshop entry presentation', () => {
  it('drops body headings that repeat the title, at any level', () => {
    const body = '# Moon Gate\n\nIntro.\n\n## moon gate ##\n\n### Basics\n\nText about Moon Gate.\n';

    expect(wikiEntryBodyWithoutTitleHeadings(body, 'Moon Gate'))
      .toBe('Intro.\n\n### Basics\n\nText about Moon Gate.\n');
  });

  it('keeps other headings, fenced code and a body without headings', () => {
    const body = '## Moon Gate history\n\n```md\n# Moon Gate\n```\n\nMoon Gate';

    expect(wikiEntryBodyWithoutTitleHeadings(body, 'Moon Gate')).toBe(body);
    expect(wikiEntryBodyWithoutTitleHeadings('', 'Moon Gate')).toBe('');
  });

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

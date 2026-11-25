import { describe, expect, it } from 'vitest';

import {
  initialWikiEntryForm,
  wikiEntryContentOfForm,
  wikiEntryFormOfContent,
  type WikiEntryForm,
} from './entry-form';

const form: WikiEntryForm = {
  title: ' Sect ',
  aliases: 'The Sect\n\n The Sect \nOld Sect',
  keywords: '',
  summary: ' A sect. ',
  body: '# Sect\n',
  category: ' factions ',
  facets: { gender: '', world: '', realm: '', realmTier: '', affiliation: '' },
  extras: '',
};

describe('Wiki entry form', () => {
  it('reads lists one per line, trimmed and without repeats', () => {
    expect(wikiEntryContentOfForm(form, 'lore')).toEqual({
      kind: 'lore',
      title: 'Sect',
      aliases: ['The Sect', 'Old Sect'],
      keywords: [],
      summary: 'A sect.',
      body: '# Sect\n',
      category: 'factions',
    });
  });

  it('sends only the facets a character has and reads extras as name and value pairs', () => {
    const content = wikiEntryContentOfForm({
      ...form,
      facets: { ...form.facets, world: ' 玄天界 ', realm: '  ' },
      extras: '灵根: 木\n体质：先天道体',
    }, 'character');

    expect(content).toMatchObject({
      kind: 'character',
      facets: { world: '玄天界' },
      extras: { 灵根: '木', 体质: '先天道体' },
    });
    expect(content?.kind === 'character' && Object.keys(content.facets)).toEqual(['world']);
    expect(wikiEntryContentOfForm(wikiEntryFormOfContent(content!), 'character')).toEqual(content);
  });

  it.each([
    ['a blank title', { title: ' ' }, 'lore'],
    ['a category with a slash', { category: 'a/b' }, 'lore'],
    ['an empty category', { category: '' }, 'lore'],
    ['an extra without a separator', { extras: 'no separator' }, 'character'],
    ['a repeated extra', { extras: 'a: 1\na: 2' }, 'character'],
    // A facet has its own field.
    ['a facet written as an extra', { extras: 'realm: 金丹' }, 'character'],
  ] as const)('rejects %s', (_case, change: Partial<WikiEntryForm>, kind) => {
    expect(wikiEntryContentOfForm({ ...form, ...change }, kind)).toBeNull();
  });

  it('starts a first revision from the released source entry', () => {
    expect(initialWikiEntryForm({
      head: null,
      source: { version: '1.0.0', name: 'Sect entry', keys: ['sect', 'order'], text: 'Source text' },
    })).toMatchObject({ title: 'Sect entry', keywords: 'sect\norder', body: 'Source text', summary: '' });
    expect(initialWikiEntryForm({ head: null, source: null }).title).toBe('');
  });
});

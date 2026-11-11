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

  it('rejects content the contract does not accept', () => {
    expect(wikiEntryContentOfForm({ ...form, title: ' ' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, category: 'a/b' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, category: '' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, extras: 'no separator' }, 'character')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, extras: 'a: 1\na: 2' }, 'character')).toBeNull();
    // A facet has its own field.
    expect(wikiEntryContentOfForm({ ...form, extras: 'realm: 金丹' }, 'character')).toBeNull();
  });

  it('starts a first revision from the released source entry', () => {
    expect(initialWikiEntryForm({
      head: null,
      source: { version: '1.0.0', name: 'Sect entry', keys: ['sect', 'order'], text: 'Source text' },
    })).toMatchObject({ title: 'Sect entry', keywords: 'sect\norder', body: 'Source text', summary: '' });
    expect(initialWikiEntryForm({ head: null, source: null }).title).toBe('');
  });
});

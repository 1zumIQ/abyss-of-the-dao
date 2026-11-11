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
  facets: '',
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

  it('reads character facets as name and value pairs and round-trips them', () => {
    const content = wikiEntryContentOfForm({ ...form, facets: 'Realm: Golden Core\n门派：青云' }, 'character');

    expect(content).toMatchObject({ kind: 'character', facets: { Realm: 'Golden Core', 门派: '青云' } });
    expect(wikiEntryContentOfForm(wikiEntryFormOfContent(content!), 'character')).toEqual(content);
  });

  it('rejects content the contract does not accept', () => {
    expect(wikiEntryContentOfForm({ ...form, title: ' ' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, category: 'a/b' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, category: '' }, 'lore')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, facets: 'no separator' }, 'character')).toBeNull();
    expect(wikiEntryContentOfForm({ ...form, facets: 'a: 1\na: 2' }, 'character')).toBeNull();
  });

  it('starts a first revision from the released source entry', () => {
    expect(initialWikiEntryForm({
      head: null,
      source: { version: '1.0.0', name: 'Sect entry', keys: ['sect', 'order'], text: 'Source text' },
    })).toMatchObject({ title: 'Sect entry', keywords: 'sect\norder', body: 'Source text', summary: '' });
    expect(initialWikiEntryForm({ head: null, source: null }).title).toBe('');
  });
});

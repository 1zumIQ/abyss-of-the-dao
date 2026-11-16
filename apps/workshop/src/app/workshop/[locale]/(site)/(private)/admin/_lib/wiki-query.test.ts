import { describe, expect, it } from 'vitest';

import { parseWikiQueuePageQuery, parseWikiRunsPageQuery } from './wiki-query';

const ENTRY = '018f0000-0000-7000-8000-00000000000a';
const WORK = '018f0000-0000-7000-8000-00000000000b';

describe('Wiki destination page queries', () => {
  it('opens on the Unreviewed queue and reads the filters and page', () => {
    expect(parseWikiQueuePageQuery({})).toEqual({
      queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null, cursor: null,
    });
    expect(parseWikiQueuePageQuery({
      queue: 'missing', q: ' 云中  子 ', work: WORK, kind: 'lore', model: 'anthropic:direct/writer@default',
      cursorSortAt: '2026-11-14T09:12:00.000Z', cursorEntryId: ENTRY,
    })).toEqual({
      queue: 'missing', search: '云中 子', packageRecordId: WORK, kind: 'lore',
      model: 'anthropic:direct/writer@default', cursor: { sortAt: '2026-11-14T09:12:00.000Z', entryId: ENTRY },
    });
  });

  it.each([
    { unknown: 'value' },
    { queue: 'runs' },
    { kind: 'regex' },
    { q: ['a', 'b'] },
    { cursorSortAt: '2026-11-14T09:12:00.000Z' },
    { work: 'not-a-record' },
  ])('rejects an invalid queue query %#', (query) => {
    expect(parseWikiQueuePageQuery(query)).toBeNull();
  });

  it('reads the runs filters and rejects another status', () => {
    expect(parseWikiRunsPageQuery({ status: 'failures' })).toEqual({ search: '', status: 'failures', startedBy: 'anyone', cursor: null });
    expect(parseWikiRunsPageQuery({ by: 'automatic' })).toMatchObject({ startedBy: 'automatic' });
    expect(parseWikiRunsPageQuery({ by: 'someone' })).toBeNull();
    expect(parseWikiRunsPageQuery({ status: 'done' })).toBeNull();
    expect(parseWikiRunsPageQuery({ cursorRunId: ENTRY })).toBeNull();
  });
});

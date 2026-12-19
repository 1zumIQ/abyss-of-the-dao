import { describe, expect, it } from 'vitest';

import { parseWikiQueueQuery, parseWikiRunsQuery } from '@/app/workshop/_lib/wiki-query';

const ENTRY = '018f0000-0000-7000-8000-00000000000a';
const WORK = '018f0000-0000-7000-8000-00000000000b';

describe('Wiki destination page queries', () => {
  it('opens on the Unreviewed queue and reads the filters and page', () => {
    expect(parseWikiQueueQuery({})).toEqual({
      queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null, cursor: null,
    });
    expect(parseWikiQueueQuery({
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
    expect(parseWikiQueueQuery(query)).toBeNull();
  });

  it('reads the runs filters and rejects another status', () => {
    expect(parseWikiRunsQuery({ status: 'failures' })).toEqual({ search: '', status: 'failures', startedBy: 'anyone', cursor: null });
    expect(parseWikiRunsQuery({ by: 'automatic' })).toMatchObject({ startedBy: 'automatic' });
    expect(parseWikiRunsQuery({ by: 'someone' })).toBeNull();
    expect(parseWikiRunsQuery({ status: 'done' })).toBeNull();
    expect(parseWikiRunsQuery({ cursorRunId: ENTRY })).toBeNull();
  });
});

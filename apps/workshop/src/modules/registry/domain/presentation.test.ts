import { describe, expect, it } from 'vitest';

import type { PublicReleaseEntryV1 } from './contracts';
import {
  exactReleasePageRoute,
  formatBytes,
  formatPublishedDateCompact,
  packagePageRoute,
  publisherInitial,
  sortedReleaseRelations,
  summarizeReleaseEntries,
  workshopDirectoryPath,
} from './presentation';

describe('Workshop Registry presentation projections', () => {
  it('builds canonical, encoded public routes without leaking raw package IDs', () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const packageId = `mod:${publisherId}.snow`;
    expect(packagePageRoute(packageId)).toBe(
      `/workshop/packages/${encodeURIComponent(packageId)}`,
    );
    expect(exactReleasePageRoute(packageId, '1.2.0')).toBe(
      `/workshop/packages/${encodeURIComponent(packageId)}/releases/1.2.0`,
    );
    expect(workshopDirectoryPath({
      query: '雪 景',
      type: 'mod',
      tag: 'character',
      cursor: 'cursor_value',
    })).toBe(
      '/workshop?query=%E9%9B%AA+%E6%99%AF&type=mod&tag=character&cursor=cursor_value',
    );
    expect(workshopDirectoryPath({ query: null, type: 'all', tag: null })).toBe('/workshop');
  });

  it('projects release content into stable, user-facing summaries', () => {
    const entries: PublicReleaseEntryV1[] = [
      { entryId: 'entry_a', kind: 'worldbook', ordinal: 0, defaultEnabled: true },
      { entryId: 'entry_b', kind: 'character', ordinal: 1, defaultEnabled: true },
      { entryId: 'entry_c', kind: 'regex', ordinal: 0, defaultEnabled: false },
    ];
    expect(summarizeReleaseEntries(entries)).toEqual([
      { kind: 'worldbook', count: 1 },
      { kind: 'character', count: 1 },
      { kind: 'regex', count: 1 },
    ]);
    expect(sortedReleaseRelations({
      'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.zed': '^2.0.0',
      'daoyuan.core': '^5.2.0',
    })).toEqual([
      { targetId: 'daoyuan.core', range: '^5.2.0' },
      {
        targetId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.zed',
        range: '^2.0.0',
      },
    ]);
    expect(formatBytes(1_536)).toBe('1.5 KiB');
    expect(publisherInitial(' 雪 作者')).toBe('雪');
  });

  it('keeps card dates compact and pinned to the canonical timezone', () => {
    expect(formatPublishedDateCompact('2026-08-27T16:00:00.000Z'))
      .toBe('2026/8/28');
  });
});

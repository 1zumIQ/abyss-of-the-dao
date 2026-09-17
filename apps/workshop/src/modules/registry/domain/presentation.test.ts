import { describe, expect, it } from 'vitest';

import {
  exactReleasePageRoute,
  formatBytes,
  formatPublishedDateCompact,
  packagePageRoute,
  publisherInitial,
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
    })).toBe(
      '/workshop?query=%E9%9B%AA+%E6%99%AF&type=mod&tag=character',
    );
    expect(workshopDirectoryPath({ query: null, type: 'all', tag: null })).toBe('/workshop');
  });

  it('formats public bytes and publisher identity', () => {
    expect(formatBytes(1_536)).toBe('1.5 KiB');
    expect(publisherInitial(' 雪 作者')).toBe('雪');
  });

  it('keeps card dates compact and pinned to the canonical timezone', () => {
    expect(formatPublishedDateCompact('2026-08-27T16:00:00.000Z'))
      .toBe('26/8/28');
  });
});

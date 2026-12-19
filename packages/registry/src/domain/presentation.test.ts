import { describe, expect, it } from 'vitest';

import {
  exactReleasePageRoute,
  formatPublishedDateCompact,
  packagePageRoute,
  publisherInitial,
  replacementTargetOwnerLabel,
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

  it('names a replacement target owner by the core ID or a package local name', () => {
    expect(replacementTargetOwnerLabel('daoyuan.core')).toBe('daoyuan.core');
    expect(replacementTargetOwnerLabel('dlc:daoyuan.workshop_character_pool')).toBe('workshop_character_pool');
    expect(replacementTargetOwnerLabel(`mod:pub_v1_${'a'.repeat(32)}.snow`)).toBe('snow');
  });

  it('takes the publisher initial from the trimmed display name', () => {
    expect(publisherInitial(' 雪 作者')).toBe('雪');
  });

  it('keeps card dates compact and pinned to the canonical timezone', () => {
    expect(formatPublishedDateCompact('2026-08-27T16:00:00.000Z'))
      .toBe('8/28/26');
  });
});

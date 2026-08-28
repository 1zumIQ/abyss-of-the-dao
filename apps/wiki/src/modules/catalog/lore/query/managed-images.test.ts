import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';

const loadLoreEntry = vi.hoisted(() => vi.fn());
const loadLoreIndex = vi.hoisted(() => vi.fn());

vi.mock('@daoyuan/catalog-data/server', () => ({
  findLoreTermSummary: vi.fn(),
  loadLoreEntry,
  loadLoreIndex,
}));

import {
  getLoreCategoryData,
  getLoreEntryData,
} from './index';

const entry: LoreRecord = {
  id: 7,
  category: '势力',
  title: '玉灵宫',
  keys: [],
  enabled: true,
  sourceComment: '',
  rawText: '位于青木域。',
  images: [{
    url: 'https://source.example/characters/images/v1/yuling.image.0123456789.webp',
    width: 1_024,
    height: 1_536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: 'https://source.example/characters/images/v1/yuling-og.image.0123456789.webp',
      width: 1_200,
      height: 630,
    },
    theme: 'default',
    tags: [],
  }],
};

describe('lore query managed images', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    vi.stubEnv('DAOYUAN_ASSET_ORIGIN', 'https://assets.example');
    loadLoreIndex.mockResolvedValue({
      sourceVersion: 'v53',
      generatedAt: '2026-08-28T00:00:00.000Z',
      stats: {
        sourceEntries: 1,
        loreCount: 1,
        byCategory: { 势力: 1 },
      },
      entries: [{
        id: entry.id,
        category: entry.category,
        title: entry.title,
        keys: entry.keys,
      }],
    });
    loadLoreEntry.mockResolvedValue({
      sourceVersion: 'v53',
      entry,
    });
  });

  it('carries projected image resources through entry and category queries', async () => {
    const entryData = await getLoreEntryData('v53', '势力', '7-玉灵宫');
    const categoryData = await getLoreCategoryData('v53', '势力');

    for (const projected of [entryData?.entry, categoryData?.categoryEntries[0]]) {
      expect(projected?.images[0]).toMatchObject({
        url: 'https://assets.example/characters/images/v1/yuling.image.0123456789.webp',
        og: {
          url: 'https://assets.example/characters/images/v1/yuling-og.image.0123456789.webp',
        },
      });
    }
  });
});

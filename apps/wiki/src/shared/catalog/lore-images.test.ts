import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';

import { createCatalogReader } from './reader';

const loadLoreEntry = vi.fn();
const loadLoreIndex = vi.fn();

const {
  getLoreCategoryData,
  getLoreEntryData,
} = createCatalogReader({
  source: { ...generatedCatalogSource, loadLoreEntry, loadLoreIndex },
  assetOrigin: () => 'https://assets.example',
});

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
  beforeEach(() => {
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

  it('carries projected image resources through entry queries', async () => {
    const entryData = await getLoreEntryData('v53', '势力', '7-玉灵宫');

    expect(entryData?.entry.images[0]).toMatchObject({
      url: 'https://assets.example/characters/images/v1/yuling.image.0123456789.webp',
      og: {
        url: 'https://assets.example/characters/images/v1/yuling-og.image.0123456789.webp',
      },
    });
  });

  it('gives category cards the summary they show instead of the body and images', async () => {
    const categoryData = await getLoreCategoryData('v53', '势力');

    expect(categoryData?.categoryEntries).toEqual([{
      id: 7,
      category: '势力',
      title: '玉灵宫',
      keys: [],
      summary: '位于青木域。',
    }]);
  });
});

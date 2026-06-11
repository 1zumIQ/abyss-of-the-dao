import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCharacterData } from './loadCharacterData';

const validData = {
  schemaVersion: 1,
  sourceVersion: 'latest',
  generatedAt: '2026-06-08T00:00:00.000Z',
  stats: {
    sourceEntries: 1,
    characterCount: 1,
    imageCount49: 1,
    imageCount50: 1,
    imageCount51: 1,
    excludedEntries: 0,
    namelessCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [],
};

describe('loadCharacterData', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.querySelector('base')?.remove();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads latest character data by default', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => validData,
      })),
    );

    await expect(loadCharacterData()).resolves.toMatchObject({ schemaVersion: 1, sourceVersion: 'latest' });
  });

  it('loads concrete version data from the document base', async () => {
    const base = document.createElement('base');
    base.href = 'https://example.test/gallery/';
    document.head.append(base);
    const fetchMock = vi.fn(async (_input: string | URL) => ({
      ok: true,
      json: async () => ({ ...validData, sourceVersion: 'v49' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await loadCharacterData('v49');

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://example.test/gallery/data/v49.json');
  });

  it('throws a readable error when a versioned fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadCharacterData('v49')).rejects.toThrow('无法加载 data/v49.json: 404');
  });
});

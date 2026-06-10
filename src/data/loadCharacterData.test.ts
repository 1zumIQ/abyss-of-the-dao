import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCharacterData } from './loadCharacterData';

const validData = {
  schemaVersion: 1,
  sourceVersion: '5.1',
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

  it('loads versioned character data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => validData,
      })),
    );

    await expect(loadCharacterData()).resolves.toMatchObject({ schemaVersion: 1, sourceVersion: '5.1' });
  });

  it('loads data.json from the document base instead of the root path', async () => {
    const base = document.createElement('base');
    base.href = 'https://example.test/gallery/';
    document.head.append(base);
    const fetchMock = vi.fn(async (_input: string | URL) => ({
      ok: true,
      json: async () => validData,
    }));
    vi.stubGlobal('fetch', fetchMock);

    await loadCharacterData();

    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toBe(new URL('data.json', document.baseURI).toString());
    expect(requestedUrl).toMatch(/\/data\.json$/);
    expect(requestedUrl).not.toBe('/data.json');
  });

  it('throws a readable error when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadCharacterData()).rejects.toThrow('无法加载 data.json: 404');
  });
});

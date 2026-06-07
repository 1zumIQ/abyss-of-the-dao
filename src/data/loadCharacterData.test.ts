import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCharacterData } from './loadCharacterData';

describe('loadCharacterData', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads versioned character data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          schemaVersion: 1,
          sourceVersion: '5.0',
          generatedAt: '2026-06-08T00:00:00.000Z',
          stats: {
            sourceEntries: 1,
            characterCount: 1,
            imageCount49: 1,
            imageCount50: 1,
            excludedEntries: 0,
            namelessCount: 0,
            missingRealmCount: 0,
            missingImageCount: 0,
          },
          characters: [],
        }),
      })),
    );

    await expect(loadCharacterData()).resolves.toMatchObject({ schemaVersion: 1, sourceVersion: '5.0' });
  });

  it('throws a readable error when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadCharacterData()).rejects.toThrow('无法加载 data.json: 404');
  });
});

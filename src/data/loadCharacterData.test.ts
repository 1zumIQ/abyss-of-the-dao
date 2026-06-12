import { stubEnv, stubGlobal, unstubAllEnvs, unstubAllGlobals } from '#test/helpers';
import { loadCharacterData } from './loadCharacterData';

// @ts-expect-error loadCharacterData requires an explicit concrete VersionKey.
const loadCharacterDataWithoutVersion: () => ReturnType<typeof loadCharacterData> = loadCharacterData;
void loadCharacterDataWithoutVersion;

const validData = {
  schemaVersion: 2,
  sourceVersion: 'v51',
  generatedAt: '2026-06-08T00:00:00.000Z',
  stats: {
    sourceEntries: 1,
    characterCount: 1,
    imageCount: 1,
    excludedEntries: 0,
    namelessCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [],
};

describe('loadCharacterData', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    document.querySelector('base')?.remove();
  });

  afterEach(() => {
    unstubAllGlobals();
  });

  it('loads the requested concrete version data path', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ schemaVersion: 2, sourceVersion: 'v51', characters: [] }),
    })) as unknown as typeof fetch;
    stubGlobal('fetch', fetchMock);

    await loadCharacterData('v51');

    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
  });

  it('loads concrete version data from the document base', async () => {
    const base = document.createElement('base');
    base.href = 'https://example.test/gallery/';
    document.head.append(base);
    const fetchMock = jest.fn(async (_input: string | URL) => ({
      ok: true,
      json: async () => ({ ...validData, sourceVersion: 'v49' }),
    }));
    stubGlobal('fetch', fetchMock);

    await loadCharacterData('v49');

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://example.test/gallery/data/v49.json');
  });

  it('throws a readable error when a versioned fetch fails', async () => {
    stubGlobal('fetch', jest.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadCharacterData('v49')).rejects.toThrow('无法加载 data/v49.json: 404');
  });
});

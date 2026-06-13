import { loadCharacterData } from './loadCharacterData';

// @ts-expect-error loadCharacterData requires an explicit concrete VersionKey.
const loadCharacterDataWithoutVersion: () => ReturnType<typeof loadCharacterData> = loadCharacterData;
void loadCharacterDataWithoutVersion;

describe('loadCharacterData', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('loads the requested concrete version from generated datasets', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const data = await loadCharacterData('v51');

    expect(data.schemaVersion).toBe(2);
    expect(data.sourceVersion).toBe('v51');
    expect(data.stats.characterCount).toBe(data.characters.length);
    expect(data.characters.some((character) => character.name === '林若悠')).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('loads each concrete version independently', async () => {
    const data49 = await loadCharacterData('v49');
    const data50 = await loadCharacterData('v50');

    expect(data49.sourceVersion).toBe('v49');
    expect(data50.sourceVersion).toBe('v50');
    expect(data49.stats.characterCount).toBe(data49.characters.length);
    expect(data50.stats.characterCount).toBe(data50.characters.length);
  });
});

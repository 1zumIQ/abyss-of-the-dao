import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { findDatasetCharacterByName, loadFortuneIndex } from './dataset';

describe('dataset lookup', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('lazy-loads index and single character modules without self-fetching static files', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('dataset lookup must not self-fetch static data');
    });
    stubGlobal('fetch', fetchMock);

    const character = await findDatasetCharacterByName('v51', '玉灵宫圣女');

    expect(character?.name).toBe('林若悠');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects latest as an invalid runtime version', async () => {
    await expect(findDatasetCharacterByName('latest', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('returns null for blank names without loading a character module', async () => {
    await expect(findDatasetCharacterByName('v51', '   ')).resolves.toBeNull();
  });

  it('lazy-loads fortune indexes from generated modules without self-fetching static files', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('fortune lookup must not self-fetch static data');
    });
    stubGlobal('fetch', fetchMock);

    const index = await loadFortuneIndex('v52');

    expect(index.stats.fortuneCount).toBe(749);
    expect(index.categories.find((category) => category.id === 'true')?.count).toBe(199);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

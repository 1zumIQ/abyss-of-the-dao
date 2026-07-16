import { stubGlobal, unstubAllGlobals } from '@daoyuan/config/testing/environment';
import { getFortuneData } from './index';

describe('fortune query', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('loads the generated fortune index through the data boundary', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('fortune query must not fetch public data');
    });
    stubGlobal('fetch', fetchMock);

    const data = await getFortuneData('v52');

    expect(data.sourceVersion).toBe('v52');
    expect(data.stats.fortuneCount).toBe(749);
    expect(data.categories.find((category) => category.id === 'true')?.count).toBe(199);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-published versions', async () => {
    await expect(getFortuneData('latest')).rejects.toThrow('Invalid version');
  });
});

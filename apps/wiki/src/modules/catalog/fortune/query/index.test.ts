import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getFortuneDescriptionsData,
  getFortuneDescriptionsResource,
  getFortuneSummaryData,
} from './index';

describe('fortune query', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('projects a description-free summary through the data boundary', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('fortune query must not fetch public data');
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await getFortuneSummaryData('v52');

    expect(data.sourceVersion).toBe('v52');
    expect(data.generatedAt).toMatch(/Z$/u);
    expect(data.stats.fortuneCount).toBe(749);
    expect(data.fortunes).toHaveLength(data.stats.fortuneCount);
    expect(data.categories.find((category) => category.id === 'true')?.count).toBe(199);
    expect(data.fortunes[0]).toEqual({
      id: expect.any(Number),
      category: expect.any(String),
      categoryLabel: expect.any(String),
      name: expect.any(String),
    });
    expect(data.fortunes[0]).not.toHaveProperty('description');
    expect(data.fortunes[0]).not.toHaveProperty('sourcePool');
    expect(data.descriptionsRevision).toMatch(/^sha256:[\da-f]{64}$/u);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('projects descriptions with the same dataset identity', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('fortune query must not fetch public data');
    });
    vi.stubGlobal('fetch', fetchMock);

    const [summary, descriptions, resource] = await Promise.all([
      getFortuneSummaryData('v52'),
      getFortuneDescriptionsData('v52'),
      getFortuneDescriptionsResource('v52'),
    ]);

    expect(descriptions).toMatchObject({
      sourceVersion: summary.sourceVersion,
      generatedAt: summary.generatedAt,
    });
    expect(descriptions.descriptions).toHaveLength(summary.stats.fortuneCount);
    expect(descriptions.descriptions.map(({ id }) => id))
      .toEqual(summary.fortunes.map(({ id }) => id));
    expect(descriptions.descriptions[0]).toEqual({
      id: summary.fortunes[0]?.id,
      description: expect.any(String),
    });
    expect(descriptions.descriptions[0]).not.toHaveProperty('name');
    expect(resource.data).toEqual(descriptions);
    expect(summary.descriptionsRevision).toBe(resource.revision);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-published versions', async () => {
    await expect(getFortuneSummaryData('latest')).rejects.toThrow('Invalid version');
    await expect(getFortuneDescriptionsData('latest')).rejects.toThrow('Invalid version');
  });
});

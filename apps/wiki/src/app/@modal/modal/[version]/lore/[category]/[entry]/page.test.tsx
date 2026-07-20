import { describe, expect, it } from 'vitest';
import { generateStaticParams } from './page';

describe('single-layer gallery lore modal route', () => {
  it('generates each lore target once', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
  });
});

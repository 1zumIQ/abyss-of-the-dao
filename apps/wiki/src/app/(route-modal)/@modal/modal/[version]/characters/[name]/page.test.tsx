import { describe, expect, it } from 'vitest';
import { generateStaticParams } from './page';

describe('single-layer gallery character modal route', () => {
  it('generates each modal target once without a background version dimension', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({
      version: 'v49',
      name: '璃宫花火',
    });
    expect(params.every((param) => !('modalVersion' in param))).toBe(true);
  });
});

import { generateStaticParams } from './page';

describe('gallery-scoped background character modal route', () => {
  it('generates background modal params for missing-in-version modal states', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({
      version: 'v52',
      modalVersion: 'v49',
      name: '璃宫花火',
    });
  });
});

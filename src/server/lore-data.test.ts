import {
  getAllKnownLoreCharacterLinks,
  getLoreEntryRouteData,
  getLoreIndexRouteData,
} from './lore-data';

describe('legacy lore scene composition', () => {
  it('adds current-version character links to lore index data', async () => {
    const data = await getLoreIndexRouteData('v51');

    expect(data.version).toBe('v51');
    expect(data.characterLinks).toContainEqual(expect.objectContaining({ name: '林若悠' }));
  });

  it('preserves entry data while composing character links', async () => {
    await expect(getLoreEntryRouteData('v51', '境界体系', '10-境界')).resolves.toMatchObject({
      entry: expect.objectContaining({ id: 10, title: '境界' }),
      characterLinks: expect.arrayContaining([
        expect.objectContaining({ name: '林若悠' }),
      ]),
    });
  });

  it('exposes all published character links for modal and embed surfaces', async () => {
    await expect(getAllKnownLoreCharacterLinks()).resolves.toContainEqual(
      expect.objectContaining({ name: '林若悠' }),
    );
  });
});

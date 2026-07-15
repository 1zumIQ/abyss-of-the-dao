import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import {
  getAllModalCharacterRouteParams,
  getCharacterDetailRouteData,
  getModalCharacterRouteData,
} from './character-data';

describe('legacy character scene composition', () => {
  it('composes character detail data with navigation, availability, and lore links', async () => {
    const routeData = await getCharacterDetailRouteData('v51', '林若悠');

    expect(routeData).toMatchObject({
      version: 'v51',
      canonicalName: '林若悠',
      matchedBy: 'name',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData?.charactersForNavigation.length).toBeGreaterThan(1);
    expect(routeData?.loreEntriesForLinks.length).toBeGreaterThan(1);
  });

  it('keeps alias and missing-version modal semantics', async () => {
    await expect(getCharacterDetailRouteData('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });

    const params = await getAllModalCharacterRouteParams();
    expect(params).toContainEqual({ version: 'v49', name: '璃宫花火' });
    expect(params).toContainEqual({ version: 'v52', name: '璃宫花火' });
    expect(new Set(params.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));

    await expect(getModalCharacterRouteData('v49', '姜梦')).resolves.toMatchObject({
      kind: 'missing-in-version',
      canonicalName: '姜梦',
      versionsWithCharacter: expect.arrayContaining(['v52']),
    });
  });

  it('returns null for unknown characters and rejects invalid versions', async () => {
    await expect(getCharacterDetailRouteData('v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterDetailRouteData('latest', '林若悠')).rejects.toThrow('Invalid version');
    await expect(getModalCharacterRouteData('latest', '不存在的人物')).rejects.toThrow('Invalid version');
  });
});

import { characterPath, decodeCharacterRouteName, isCanonicalRouteName, versionPath } from './characterRoute';

describe('character route helpers', () => {
  it('builds version and encoded character paths', () => {
    expect(versionPath('v51')).toBe('/v51');
    expect(characterPath('v51', '林若悠')).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(characterPath('v49', 'A+B')).toBe('/v49/characters/A%2BB');
  });

  it('decodes route names without treating plus signs as spaces', () => {
    expect(decodeCharacterRouteName('%E6%9E%97%E8%8B%A5%E6%82%A0')).toBe('林若悠');
    expect(decodeCharacterRouteName('A%2BB')).toBe('A+B');
    expect(decodeCharacterRouteName('A+B')).toBe('A+B');
  });

  it('detects canonical route names after decoding', () => {
    expect(isCanonicalRouteName('林若悠', '林若悠')).toBe(true);
    expect(isCanonicalRouteName('%E6%9E%97%E8%8B%A5%E8%8B%A5%E6%82%A0', '林若悠')).toBe(false);
    expect(isCanonicalRouteName('%E6%9E%97%E8%8B%A5%E6%82%A0', '林若悠')).toBe(true);
    expect(isCanonicalRouteName('玉灵宫圣女', '林若悠')).toBe(false);
  });
});

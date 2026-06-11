import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCharacterData,
  extractImageMapFromDeclaration,
  extractReferenceCharacterOverlays,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from './data-cleaner';
import { scopeOverlayImagesToVersion } from './build-data';

const root = process.cwd();
const source49JsonPath = path.join(root, 'data/《道渊》4.9版本.json');
const sourceJsonPath = path.join(root, 'data/《道渊》5.1版本.json');
const source50JsonPath = path.join(root, 'data/《道渊》5.0版本.json');
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const manualOverlayPath = path.join(root, 'data/character-overrides.json');

function expectOnlyCurrentImageSlotPopulated(data: ReturnType<typeof buildCharacterData>, version: 'v49' | 'v50' | 'v51') {
  const offSlotImages = data.characters.flatMap((item) =>
    Object.entries(item.images)
      .filter(([versionKey, value]) => versionKey !== version && value)
      .map(([versionKey]) => `${item.name}:${versionKey}`),
  );

  expect(offSlotImages).toEqual([]);
}

describe('real data build', () => {
  it('extracts images and only keeps character entries', () => {
    const source49 = JSON.parse(fs.readFileSync(source49JsonPath, 'utf8')) as unknown;
    const source50 = JSON.parse(fs.readFileSync(source50JsonPath, 'utf8')) as unknown;
    const source51 = JSON.parse(fs.readFileSync(sourceJsonPath, 'utf8')) as unknown;
    const html = fs.readFileSync(referenceHtmlPath, 'utf8');
    const images49Html = extractImageMapFromDeclaration(html, 'characters');
    const images49Json = extractImageMapFromDeclaration(
      (source49 as any).data.extensions.regex_scripts.find(
        (script: any) => script.scriptName === 'MVU状态栏',
      ).replaceString,
      'charPortraits',
    );
    const images50 = extractImageMapFromDeclaration(
      (source50 as any).data.extensions.regex_scripts.find(
        (script: any) => script.scriptName === 'MVU状态栏',
      ).replaceString,
      'charPortraits',
    );
    const images51 = extractImageMapFromDeclaration(
      (source51 as any).data.extensions.regex_scripts.find(
        (script: any) => script.scriptName === 'MVU状态栏',
      ).replaceString,
      'charPortraits',
    );
    const manualOverlays = parseVersionedCharacterOverlayMap(
      JSON.parse(fs.readFileSync(manualOverlayPath, 'utf8')) as unknown,
      'data/character-overrides.json',
    );
    const referenceOverlays = extractReferenceCharacterOverlays(html);
    const data49 = buildCharacterData(
      source49,
      { v49: { ...images49Html, ...images49Json }, v50: {}, v51: {} },
      new Date('2026-06-08T00:00:00.000Z'),
      scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v49'), 'v49'),
      'v49',
      manualOverlays.textReplacements,
    );
    const data50 = buildCharacterData(
      source50,
      { v49: {}, v50: images50, v51: {} },
      new Date('2026-06-08T00:00:00.000Z'),
      scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v50'), 'v50'),
      'v50',
      manualOverlays.textReplacements,
    );
    const data51 = buildCharacterData(
      source51,
      { v49: {}, v50: {}, v51: images51 },
      new Date('2026-06-08T00:00:00.000Z'),
      scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v51'), 'v51'),
      'v51',
      manualOverlays.textReplacements,
    );

    expect(data49.sourceVersion).toBe('v49');
    expect(data50.sourceVersion).toBe('v50');
    expect(data51.sourceVersion).toBe('v51');
    expect(data49.characters.length).toBeGreaterThanOrEqual(140);
    expect(data50.characters.length).toBeGreaterThanOrEqual(140);
    expect(data51.characters.length).toBeGreaterThanOrEqual(140);
    expect(data49.characters.find((item) => item.name === '林若悠')?.images.v49).toContain('https://');
    expect(data50.characters.find((item) => item.name === '林若悠')?.images.v50).toContain('https://');
    expect(data51.characters.find((item) => item.name === '林若悠')?.images.v51).toContain('https://');
    expectOnlyCurrentImageSlotPopulated(data49, 'v49');
    expectOnlyCurrentImageSlotPopulated(data50, 'v50');
    expectOnlyCurrentImageSlotPopulated(data51, 'v51');
    expect(data51.stats.missingGenderCount).toBe(0);
    expect(data51.stats.missingRealmCount).toBe(0);
    expect(data51.characters.length).toBeLessThanOrEqual(170);
    expect(data51.characters.some((item) => /地点|势力|物品|灵宠|秘境/.test(item.sourceComment))).toBe(false);
    expect(data51.characters.find((item) => item.name === '林若悠')).toMatchObject({
      realmTier: '玄仙境',
      images: expect.objectContaining({ v51: expect.stringContaining('https://') }),
    });
    expect(JSON.stringify(data51.characters)).not.toContain('候小妹');
    expect(data51.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      sourceComment: '详细人物:侯小妹',
      gender: '女',
      realm: '筑基初期',
    });
    expect(data51.characters.find((item) => item.name === '白小纯')?.rawText).toContain('和侯小妹一起');
    expect(data51.characters.find((item) => item.name === '乔梦玉')).toBeTruthy();
    expect(data51.characters.find((item) => item.name === '白疏影')).toBeTruthy();
    expect(data49.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      gender: '女',
      images: expect.objectContaining({ v49: expect.stringContaining('https://') }),
    });
    expect(data51.characters.find((item) => item.name === '苏媚')).toMatchObject({
      affiliation: '合欢宗、南梁古国',
      affiliations: ['合欢宗', '南梁古国'],
    });
    expect(data51.characters.find((item) => item.name === '萧婉儿')).toMatchObject({
      affiliation: '南梁古国',
      affiliations: ['南梁古国'],
    });
    expect(data51.characters.find((item) => item.name === '李牧')).toMatchObject({
      affiliation: '大周仙朝',
      affiliations: ['大周仙朝'],
    });
    expect(data51.characters.find((item) => item.name === '孔灵月')).toMatchObject({
      affiliation: '五色孔雀族',
      affiliations: ['五色孔雀族'],
    });
    expect(data51.characters.find((item) => item.name === '苏千媚')).toMatchObject({
      affiliation: '九尾天狐族',
      affiliations: ['九尾天狐族'],
    });
    expect(data51.characters.find((item) => item.name === '长孙镜华')).toMatchObject({
      affiliation: '柳蛇族',
      affiliations: ['柳蛇族'],
    });
    expect(data51.characters.filter((item) => item.affiliations?.includes('妖族')).map((item) => item.name)).toEqual([]);
  });
});

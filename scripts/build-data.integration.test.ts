import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCharacterData,
  extractImageMapFromDeclaration,
  extractReferenceCharacterOverlays,
  mergeCharacterOverlayMaps,
  parseCharacterOverlayMap,
} from './data-cleaner';

const root = process.cwd();
const sourceJsonPath = path.join(root, 'data/《道渊》5.1版本.json');
const source50JsonPath = path.join(root, 'data/《道渊》5.0版本.json');
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const manualOverlayPath = path.join(root, 'data/character-overrides.json');

describe('real data build', () => {
  it('extracts images and only keeps character entries', () => {
    const source = JSON.parse(fs.readFileSync(sourceJsonPath, 'utf8')) as unknown;
    const source50 = JSON.parse(fs.readFileSync(source50JsonPath, 'utf8')) as unknown;
    const html = fs.readFileSync(referenceHtmlPath, 'utf8');
    const mvuScript = (source as any).data.extensions.regex_scripts.find(
      (script: any) => script.scriptName === 'MVU状态栏',
    ).replaceString;
    const mvu50Script = (source50 as any).data.extensions.regex_scripts.find(
      (script: any) => script.scriptName === 'MVU状态栏',
    ).replaceString;
    const images49 = extractImageMapFromDeclaration(html, 'characters');
    const images50 = extractImageMapFromDeclaration(mvu50Script, 'charPortraits');
    const images51 = extractImageMapFromDeclaration(mvuScript, 'charPortraits');
    const overlays = mergeCharacterOverlayMaps(
      extractReferenceCharacterOverlays(html),
      parseCharacterOverlayMap(JSON.parse(fs.readFileSync(manualOverlayPath, 'utf8')) as unknown, 'data/character-overrides.json'),
    );
    const data = buildCharacterData(source, images49, images50, new Date('2026-06-08T00:00:00.000Z'), overlays, '5.1', images51);

    expect(data.sourceVersion).toBe('5.1');
    expect(data.stats.sourceEntries).toBe(285);
    expect(data.stats.imageCount49).toBe(136);
    expect(data.stats.imageCount50).toBe(148);
    expect(data.stats.imageCount51).toBe(148);
    expect(data.stats.missingGenderCount).toBe(0);
    expect(data.stats.missingRealmCount).toBe(0);
    expect(data.stats.missingImageCount).toBe(0);
    expect(data.characters.length).toBeGreaterThanOrEqual(140);
    expect(data.characters.length).toBeLessThanOrEqual(170);
    expect(data.characters.some((item) => /地点|势力|物品|灵宠|秘境/.test(item.sourceComment))).toBe(false);
    expect(data.characters.find((item) => item.name === '林若悠')).toMatchObject({
      realmTier: '玄仙境',
      images: expect.objectContaining({ v49: expect.stringContaining('https://'), v50: expect.stringContaining('https://'), v51: expect.stringContaining('https://') }),
    });
    expect(data.characters.find((item) => item.name === '乔梦玉')).toBeTruthy();
    expect(data.characters.find((item) => item.name === '白疏影')).toBeTruthy();
    expect(data.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      gender: '女',
      images: expect.objectContaining({ v49: expect.stringContaining('https://') }),
    });
    expect(data.characters.find((item) => item.name === '苏媚')).toMatchObject({
      affiliation: '合欢宗、南梁古国',
      affiliations: ['合欢宗', '南梁古国'],
    });
    expect(data.characters.find((item) => item.name === '萧婉儿')).toMatchObject({
      affiliation: '南梁古国',
      affiliations: ['南梁古国'],
    });
    expect(data.characters.find((item) => item.name === '李牧')).toMatchObject({
      affiliation: '大周仙朝',
      affiliations: ['大周仙朝'],
    });
    expect(data.characters.find((item) => item.name === '孔灵月')).toMatchObject({
      affiliation: '五色孔雀族',
      affiliations: ['五色孔雀族'],
    });
    expect(data.characters.find((item) => item.name === '苏千媚')).toMatchObject({
      affiliation: '九尾天狐族',
      affiliations: ['九尾天狐族'],
    });
    expect(data.characters.find((item) => item.name === '长孙镜华')).toMatchObject({
      affiliation: '柳蛇族',
      affiliations: ['柳蛇族'],
    });
    expect(data.characters.filter((item) => item.affiliations?.includes('妖族')).map((item) => item.name)).toEqual([]);
  });
});

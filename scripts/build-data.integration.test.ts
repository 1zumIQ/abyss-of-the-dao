import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCharacterData, extractImageMapFromDeclaration } from './data-cleaner';

const root = process.cwd();
const sourceJsonPath = path.join(root, 'data/《道渊》5.0版本.json');
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');

describe('real data build', () => {
  it('extracts images and only keeps character entries', () => {
    const source = JSON.parse(fs.readFileSync(sourceJsonPath, 'utf8')) as unknown;
    const html = fs.readFileSync(referenceHtmlPath, 'utf8');
    const mvuScript = (source as any).data.extensions.regex_scripts.find(
      (script: any) => script.scriptName === 'MVU状态栏',
    ).replaceString;
    const images49 = extractImageMapFromDeclaration(html, 'characters');
    const images50 = extractImageMapFromDeclaration(mvuScript, 'charPortraits');
    const data = buildCharacterData(source, images49, images50, new Date('2026-06-08T00:00:00.000Z'));

    expect(data.stats.sourceEntries).toBe(285);
    expect(data.stats.imageCount49).toBe(136);
    expect(data.stats.imageCount50).toBe(148);
    expect(data.characters.length).toBeGreaterThanOrEqual(140);
    expect(data.characters.length).toBeLessThanOrEqual(170);
    expect(data.characters.some((item) => /地点|势力|物品|灵宠|秘境/.test(item.sourceComment))).toBe(false);
    expect(data.characters.find((item) => item.name === '林若悠')).toMatchObject({
      realmTier: '玄仙境',
      images: expect.objectContaining({ v49: expect.stringContaining('https://'), v50: expect.stringContaining('https://') }),
    });
    expect(data.characters.find((item) => item.name === '乔梦玉')).toBeTruthy();
    expect(data.characters.find((item) => item.name === '白疏影')).toBeTruthy();
  });
});

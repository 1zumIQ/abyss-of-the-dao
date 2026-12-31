import { readFileSync } from 'node:fs';
import { AFFILIATIONS } from '@daoyuan/content/character/domain';
import { describe, expect, it } from 'vitest';
import { characterLocations, DISTANCES, LANDS, LOCATION_IDS, PLACES, UNRECORDED, type Distance } from './index';

const LATEST = 'v57';
const catalog = new URL(`../../../data/generated/catalog/${LATEST}/`, import.meta.url);

function loreText(id: number): string {
  const artifact = JSON.parse(readFileSync(new URL(`lore/${id}.json`, catalog), 'utf8')) as { data: { entry: { rawText: string } } };
  return artifact.data.entry.rawText;
}

function measured({ from, to }: Distance): number | null {
  const [a, b] = [from, to].map((id) => PLACES.find((place) => place.id === id)?.at);
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null;
}

/** The lore contradicts itself here; the README records which statement each position follows. */
const CONFLICTING: readonly Distance[] = [
  { from: 'luoying', to: 'wanfa', distance: 300, lore: 302, quote: '向北与万法宗相距三百亿里' },
  { from: 'yunfu', to: 'zhaixing', distance: 500, lore: 248, quote: '向北五百亿里至星道宗悬岛下方' },
];

describe('atlas', () => {
  it.each([...LANDS, ...PLACES])('quotes the lore for $name', ({ lore, scene }) => {
    expect(loreText(lore)).toContain(scene);
  });

  it.each(LANDS.filter(({ plane }) => plane === 'immortal'))('gives $name the bearing its lore words', ({ lore, bearing }) => {
    expect(loreText(lore)).toContain(bearing);
  });

  it.each(DISTANCES)('keeps $from $distance from $to', (statement) => {
    expect(loreText(statement.lore)).toContain(statement.quote);
    const distance = measured(statement);
    // 五行碎层 has a recorded distance but no bearing, so it has no position to measure.
    if (distance === null) expect(statement.from).toBe('suiceng');
    else expect(Math.abs(distance - statement.distance)).toBeLessThan(2);
  });

  it.each(CONFLICTING)('still cannot satisfy $from to $to', (statement) => {
    expect(loreText(statement.lore)).toContain(statement.quote);
    expect(Math.abs((measured(statement) ?? 0) - statement.distance)).toBeGreaterThan(40);
  });

  it('places every faction except those the lore gives no seat', () => {
    const unplaced = AFFILIATIONS.filter((faction) => characterLocations({ name: '', affiliations: [faction] }).has(UNRECORDED));
    // 守护者 are placed one by one, through the secret realm each guards.
    expect(unplaced).toEqual(['黑金阁', '空娆谷', '守护者', '散修']);
  });

  it('puts a character in its place and that place\'s land', () => {
    expect([...characterLocations({ name: '白薇', affiliations: ['蜀山剑门'] })]).toEqual(['shushan', 'zhongzhou']);
    expect([...characterLocations({ name: '霜甄', affiliations: ['守护者'] })]).toEqual(['jianzhong', 'ximo']);
  });

  it('places characters by region even when their faction has no seat', () => {
    expect(characterLocations({ name: '古娜扎', affiliations: ['空娆谷'] })).toEqual(new Set(['ximo']));
    expect(characterLocations({ name: '红莲', affiliations: ['散修'] })).toEqual(new Set(['nanli', 'zhongzhou']));
  });

  it('places 柳青螭 with 柳舞蝶 in the same household', () => {
    const home = characterLocations({ name: '柳舞蝶', affiliations: ['大周仙朝'] });
    expect(characterLocations({ name: '柳青螭', affiliations: ['散修'] })).toEqual(home);
  });

  it('keeps both places and counts their shared land once', () => {
    expect([...characterLocations({ name: '卡斯蒂利亚·哈布斯堡', affiliations: ['散修'] })].sort()).toEqual(['jiankang', 'shushan', 'zhongzhou']);
  });

  it('keeps an immortal affiliation alongside a mortal residence', () => {
    expect(characterLocations({ name: '檀虹羽', affiliations: ['云上瑶池'] })).toEqual(new Set(['yaochi', 'zhongzhou']));
  });

  it('names each location once', () => {
    expect(new Set(LOCATION_IDS).size).toBe(LOCATION_IDS.length);
  });
});

import { describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { SITES, wandererAt } from './art/sites';
import { createCamera, WORLD } from './camera';
import { LAND_NAMES } from './scene';
import { placeNames, slotOffset, type Box, type Mark } from './labels';

const boxes = (marks: readonly Mark[], slots: ReadonlyMap<string, number | null>): Box[] => marks.flatMap((mark) => {
  const slot = slots.get(mark.id);
  if (slot === null || slot === undefined) return [];
  const { x, y } = slotOffset(slot, mark);
  return [{ x: mark.x + x, y: mark.y + y, width: mark.width, height: mark.height }];
});
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height;

/** Every place on a stage that shows the whole mortal world, with names as wide as they are drawn, and the lands' own names. */
function worldView(width: number, height: number, seconds: number): Readonly<{ marks: Mark[]; lands: Box[] }> {
  const glyph = 13;
  const camera = createCamera(2);
  camera.resize({ width, height });
  camera.flyTo(WORLD, true);
  const { east, north, scale } = camera.view;
  const marks = PLACES.map(({ id, name, at }) => {
    const [x, y] = id === 'tianji' ? wandererAt(seconds) : SITES[id].anchor ?? at ?? [0, 0];
    return { id, x: (x - east) * scale + width / 2, y: (north - y) * scale + height / 2, width: name.length * (glyph + 0.6) + 11, height: glyph * 1.3 + 2 };
  }).filter(({ x, y }) => x > 0 && y > 0 && x < width && y < height);
  const lands = LANDS.filter(({ plane }) => plane === 'xuantian').map(({ id, name }) => {
    const [x, y] = LAND_NAMES[id];
    return { x: (x - east) * scale + width / 2, y: (north - y) * scale + height / 2, width: name.length * 31, height: 54 };
  });
  return { marks, lands };
}

describe('placeNames', () => {
  it.each([[944, 720], [944, 800], [1104, 900], [1584, 1080]].flatMap(([width, height]) => [0, 400, 900, 1500].map((seconds) => [width, height, seconds])))('names every place on a %i by %i view of the whole world, wherever 天机阁 drifts (%i s)', (width, height, seconds) => {
    const { marks, lands } = worldView(width, height, seconds);
    const slots = placeNames(marks, lands, { width });
    expect(marks.filter(({ id }) => slots.get(id) === null).map(({ id }) => id)).toEqual([]);
    const names = [...boxes(marks, slots), ...lands];
    for (const [index, name] of names.entries()) {
      expect(names.slice(index + 1).filter((other) => overlaps(name, other))).toEqual([]);
      expect(marks.filter(({ x, y }) => overlaps(name, { x, y, width: 8, height: 8 }))).toEqual([]);
    }
  });

  it('has a spot for the name of every land and domain', () => {
    expect(new Set(Object.keys(LAND_NAMES))).toEqual(new Set(LANDS.map(({ id }) => id)));
  });

  it('keeps clear of reserved boxes and hides a name with no room', () => {
    const mark = { id: 'a', x: 0, y: 0, width: 40, height: 16 };
    expect(placeNames([mark], [{ x: 30, y: 0, width: 40, height: 16 }]).get('a')).not.toBe(0);
    expect(placeNames([mark], [{ x: 0, y: 0, width: 900, height: 900 }]).get('a')).toBeNull();
  });

  it('turns a name away from the side that would cut it off', () => {
    const mark = { id: 'a', x: 380, y: 100, width: 60, height: 16 };
    const slot = placeNames([mark], [], { width: 390 }).get('a') ?? 0;
    expect(mark.x + slotOffset(slot, mark).x + mark.width / 2).toBeLessThanOrEqual(390);
  });

  it('keeps a name where it was while that still fits', () => {
    const mark = { id: 'a', x: 0, y: 0, width: 40, height: 16 };
    expect(placeNames([mark], [], { previous: new Map([['a', 3]]) }).get('a')).toBe(3);
    expect(placeNames([mark], [{ x: 0, y: -17, width: 40, height: 16 }], { previous: new Map([['a', 3]]) }).get('a')).not.toBe(3);
  });

  it('never hides the name the reader is at', () => {
    const crowd = Array.from({ length: 12 }, (_, index) => ({ id: String(index), x: index * 3, y: 0, width: 60, height: 18 }));
    const slots = placeNames([...crowd, { id: 'here', x: 18, y: 2, width: 60, height: 18, first: true }], []);
    expect(slots.get('here')).not.toBeNull();
  });
});

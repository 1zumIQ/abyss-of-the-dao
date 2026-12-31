import { describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { changedBy } from '../art/lands';
import { LAND_NAMES, markOf } from '../art/sites';
import { createCamera, WORLD } from './camera';
import { MARK, meets, nameOffset, placeNames, type Box, type Mark } from './labels';

const STAGE = { width: 1000, height: 800 };
const mark = (id: string, x: number, y: number, more: Partial<Mark> = {}): Mark => ({ id, x, y, width: 60, height: 20, ...more });

/** Every place on a stage of the mortal world, zoomed in by a factor, with names as wide as they are drawn. */
function worldView(width: number, height: number, factor: number): Mark[] {
  const glyph = 13;
  const camera = createCamera(() => 2, () => changedBy([]));
  camera.resize({ width, height });
  camera.flyTo(WORLD, 0);
  camera.zoom(factor, undefined, undefined, false);
  return PLACES.map(({ id, name }) => {
    const [x, y] = camera.at(markOf(id) ?? [NaN, NaN]);
    return { id, x, y, width: name.length * (glyph + 0.6) + 11, height: glyph * 1.3 + 2 };
  }).filter(({ x, y }) => x > 0 && y > 0 && x < width && y < height);
}

describe('placeNames', () => {
  it.each([[384, 304], [390, 844], [1600, 1000]].flatMap(([width, height]) => [1, 1.8, 3.2, 6].map((factor) => [width, height, factor])))('keeps names whole and clear of each other on a %i by %i stage at %f times the whole world', (width, height, factor) => {
    const marks = worldView(width, height, factor);
    const slots = placeNames(marks, [], { stage: { width, height } });
    const taken = marks.flatMap((each): Box[] => {
      const slot = slots.get(each.id) ?? null;
      return slot === null ? [] : [{ x: each.x, y: each.y, ...MARK }, { ...each, x: each.x + nameOffset(slot, each.width) }];
    });
    const names = taken.filter((_, index) => index % 2 === 1);
    expect(names.length).toBeGreaterThan(0);
    for (const [index, name] of names.entries()) {
      expect(taken.filter((other) => other !== name && meets(name, other)), String(index)).toEqual([]);
      expect(Math.min(name.x - name.width / 2, width - name.x - name.width / 2)).toBeGreaterThanOrEqual(0);
    }
  });

  it('has a spot for the name of every land and domain', () => {
    expect(new Set(Object.keys(LAND_NAMES))).toEqual(new Set(LANDS.map(({ id }) => id)));
  });

  it('names the more important of two places that lie close together', () => {
    const slots = placeNames([mark('capital', 500, 400), mark('village', 504, 404)], [], { stage: STAGE });
    expect([slots.get('capital'), slots.get('village')]).toEqual([0, null]);
  });

  it('names a place on its other side where the first is taken or cut off', () => {
    const slots = placeNames([mark('blocked', 500, 400), mark('edge', 980, 200)], [{ x: 540, y: 400, width: 40, height: 20 }], { stage: STAGE });
    expect([slots.get('blocked'), slots.get('edge')]).toEqual([1, 1]);
  });

  it('leaves out the name of a place that is cut off itself', () => {
    expect(placeNames([mark('edge', 996, 400)], [], { stage: STAGE }).get('edge')).toBeNull();
  });

  it('keeps a name on its side only while the map moves', () => {
    const previous = new Map([['a', 1]]);
    expect(placeNames([mark('a', 500, 400)], [], { previous, moving: true, stage: STAGE }).get('a')).toBe(1);
    expect(placeNames([mark('a', 500, 400)], [], { previous, stage: STAGE }).get('a')).toBe(0);
  });

  it('keeps a shown name where a new one would find too little air', () => {
    const marks = [mark('above', 500, 400), mark('below', 500, 425)];
    expect(placeNames(marks, [], { stage: STAGE }).get('below')).toBeNull();
    expect(placeNames(marks, [], { previous: new Map([['below', 0]]), stage: STAGE }).get('below')).toBe(0);
  });

  it('never hides the name the reader is at', () => {
    const slots = placeNames([mark('capital', 500, 400), mark('here', 504, 404, { always: true })], [], { stage: STAGE });
    expect(slots.get('here')).toBe(0);
  });
});

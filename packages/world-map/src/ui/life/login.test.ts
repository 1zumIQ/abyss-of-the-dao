import { describe, expect, it } from 'vitest';
import { createBars, FOCAL, foundAt, LOGIN_TIME, panelAt, REACH, stageAt, titleAt, travelled } from './login';

const { dives, senses, checks, every, language, opens, agrees, folds, ends } = LOGIN_TIME;
const moments = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 60) }, (_, frame) => from + frame / 60);
/** Half of what a desktop and a phone held upright show, in shares of the shorter side. */
const SCREENS = [['wide', .8, .5], ['tall', .5, 1.08]] as const;

describe('the dive', () => {
  const rows = createBars();
  const bars = Array.from({ length: rows.length / 8 }, (_, index) => {
    const [turn, off, half, , near, far] = rows.subarray(index * 8);
    return { turn, off, half, near, far };
  });

  it('draws what is nearer to the way of the reader over what lies farther off, whenever that is', () => {
    expect(bars.every(({ off }, index) => index === 0 || off <= bars[index - 1].off)).toBe(true);
  });

  // The film is what counts (`tooling/kit/flashes.py`). This tells whoever changes the bars before that.
  it('lets hardly any direction be covered and bared more than twice in a second', () => {
    const [edge, directions] = [.95, 720];
    // Thinner ones only tint a part of what the eye takes in at once.
    const broad = bars.filter(({ half }) => half > .012);
    const times = moments(dives, senses);
    const flickers = Array.from({ length: directions }, (_, index) => index * Math.PI * 2 / directions).filter((direction) => {
      const over = broad.filter(({ turn, half }) => Math.abs(Math.atan2(Math.sin(turn - direction), Math.cos(turn - direction))) < half);
      const covered = times.map((time) => over.some(({ off, near, far }) => { const deep = off * FOCAL / edge + travelled(time); return deep > near && deep < far; }));
      const begins = times.filter((_, frame) => covered[frame] && !covered[frame - 1]);
      return begins.some((time, at) => begins[at + 2] - time < 1);
    });
    expect(flickers.length / directions).toBeLessThan(.15);
  });

  it('always shows some bars that are only coming and some that are leaving, by which one sees how fast it goes', () => {
    for (const time of moments(1.2, 2.4)) {
      const seen = bars.filter(({ half }) => half > .05).map(({ off, near, far }) => [near, far].map((end) => { const away = end - travelled(time); return away > 0 ? off * FOCAL / away : Infinity; }));
      expect(seen.filter(([front]) => front > .1 && front < .6).length + seen.filter(([, back]) => back > .1 && back < .6).length, `at ${time.toFixed(2)}`).toBeGreaterThan(3);
    }
  });
});

it('has the title come up to its place, in which it comes to rest', () => {
  const scales = moments(-1, 0).map((time) => titleAt(time).scale);
  expect(scales.every((scale, index) => index === 0 || scale > scales[index - 1])).toBe(true);
  expect(1 - scales[scales.length - 1]).toBeLessThan(.01);
  expect(titleAt(-1).clear).toBe(0);
});

it('lets the title stand until the reader sets out, and makes its lines thin before they move', () => {
  for (const time of [0, .3, .5]) expect(titleAt(time)).toMatchObject({ scale: 1, breadth: 1, thin: 0, clear: 1, shown: true });
  const flying = moments(dives - .2, dives + .4).map(titleAt).filter(({ shown }) => shown);
  expect(flying.at(-1)?.scale).toBeGreaterThan(20);
  expect(flying.filter(({ scale }) => scale > 1.1).every(({ thin }) => thin > .9)).toBe(true);
});

describe.each(SCREENS)('the five senses on a %s screen', (_, wide, high) => {
  it('are spoken of one after the other, and each is answered while its name still stands', () => {
    const spoken = moments(senses, ends).flatMap((time) => { const stage = stageAt(time, wide, high); return stage?.speaks ? [stage] : []; });
    expect([...new Set(spoken.map(({ sense }) => sense))]).toEqual([0, 1, 2, 3, 4]);
    for (let sense = 0; sense < 5; sense += 1) {
      const own = spoken.filter((stage) => stage.sense === sense);
      expect(own.length / 60, `sense ${sense}`).toBeGreaterThan(.24);
      expect([own[0].answered, own.at(-1)?.answered]).toEqual([false, true]);
    }
  });

  it('leave the big disc one by one, and stand confirmed in the column before the login opens', () => {
    const counts = moments(senses, opens).map((time) => foundAt(time, wide, high).length);
    expect([...new Set(counts)]).toEqual([0, 1, 2, 3, 4, 5]);
    const seated = foundAt(opens - .01, wide, high);
    for (const { x, y, radius, green, hollow } of seated) {
      expect([green, hollow]).toEqual([1, 0]);
      expect(x).toBeGreaterThan(0);
      expect(x + radius).toBeLessThan(wide);
      expect(Math.abs(y) + radius).toBeLessThan(high);
    }
    expect(seated.every(({ y }, index) => index === 0 || y < seated[index - 1].y)).toBe(true);
    expect(checks + 5 * every).toBeLessThan(language);
  });

  it('line up in the panel before all of them agree, evenly and without touching, and are gone with it', () => {
    const lined = foundAt(agrees, wide, high).map(({ x, y, radius }) => ({ x, y, radius })).sort((a, b) => a.x - b.x);
    expect(new Set(lined.map(({ y }) => y.toFixed(3))).size).toBe(1);
    const steps = lined.slice(1).map(({ x }, index) => x - lined[index].x);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(.001);
    expect(Math.min(...steps)).toBeGreaterThan(2 * lined[0].radius);
    expect(lined[0].x - lined[0].radius).toBeGreaterThanOrEqual(-Math.min(REACH, wide) - .001);
    expect(foundAt(ends, wide, high)).toEqual([]);
  });
});

it('keeps the destination still for half a second, then folds it into the level line', () => {
  expect(folds - agrees).toBeGreaterThan(.5);
  expect(moments(agrees, folds).map(panelAt).every(({ parted, stands, agreed }) => parted > .999 && stands === 1 && agreed)).toBe(true);
  expect(panelAt(ends)).toMatchObject({ stands: 0, line: 1 });
});

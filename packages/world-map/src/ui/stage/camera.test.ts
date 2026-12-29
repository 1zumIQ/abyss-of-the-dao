import { describe, expect, it } from 'vitest';
import type { Extent } from '@daoyuan/world-map/atlas';
import { middleOf } from '../art/ground';
import { closestAt } from '../art/index';
import { changedBy } from '../art/lands';
import { SCROLL } from '../art/scroll';
import type { View } from '../render/look';
import { createCamera, flightPath, HEAVEN, REALM_BORDER, WORLD } from './camera';

const CAPITAL: Extent = [-140, -380, 120, -120];
const untouched = changedBy([]);

function at(width: number, height: number, ratio = 2) {
  const camera = createCamera(() => ratio, () => untouched);
  camera.resize({ width, height });
  return camera;
}

describe('flightPath', () => {
  const from = { east: 0, north: 0, scale: 0.09 };
  it.each([
    ['closing in on a place', { east: 1800, north: 1050, scale: 4 }],
    ['zooming on the spot', { east: 0, north: 0, scale: 3 }],
    ['moving without zooming', { east: 5600, north: 0, scale: 0.09 }],
  ])('starts and ends exactly when %s', (_, to) => {
    const path = flightPath(from, to, 1000);
    for (const [distance, view] of [[0, from], [path.length, to]] as const) {
      const reached = path.at(distance);
      expect(reached.scale / view.scale).toBeCloseTo(1, 6);
      expect(Math.hypot(reached.east - view.east, reached.north - view.north) * view.scale).toBeLessThan(distance === 0 && path.at(0).east === to.east ? 1 : 0.01);
    }
  });

  it('draws back between two distant places', () => {
    const path = flightPath({ east: 0, north: -283, scale: 4 }, { east: 3000, north: 1050, scale: 4 }, 1000);
    expect(path.at(path.length / 2).scale).toBeLessThan(1);
  });
});

describe('createCamera', () => {
  it('opens a tall stage on the whole scroll and a wide one on the mortal world', () => {
    const tall = at(390, 700);
    tall.flyTo(WORLD, 0);
    expect(tall.view.north - 350 / tall.view.scale).toBeGreaterThanOrEqual(SCROLL[1] - 1);
    const wide = at(1100, 900);
    wide.flyTo(WORLD, 0);
    expect(wide.view.north + 450 / wide.view.scale).toBeLessThan(6000);
  });

  it('keeps the spot under the pointer while it zooms', () => {
    const camera = at(1000, 800);
    camera.flyTo(CAPITAL, 0);
    camera.zoom(0.5, 200, 650, false);
    const under = (x: number, y: number) => [camera.view.east + (x - 500) / camera.view.scale, camera.view.north - (y - 400) / camera.view.scale];
    const before = under(200, 650);
    camera.zoom(1.6, 200, 650, false);
    expect(under(200, 650)[0]).toBeCloseTo(before[0], 4);
    expect(under(200, 650)[1]).toBeCloseTo(before[1], 4);
  });

  it('finishes a wheel step out over the wilds for a reader who came there from a place that is painted finer', () => {
    const camera = at(1440, 900);
    camera.flyTo(CAPITAL, 0);
    camera.zoom(1000, 720, 450, false);
    const close = camera.view.scale;
    camera.pan(-1300 * close, 0);
    camera.zoom(.25);
    for (let i = 1; i <= 60; i++) camera.step(i * 1000 / 60, 1 / 60);
    expect(camera.view.scale / close).toBeCloseTo(.25, 2);
  });

  it.each([1, 2])('brings a wonder no closer than a reader can come there, with %i pixels to a CSS pixel', (ratio) => {
    const [lent, own] = [0, 1].map(() => {
      const camera = createCamera(() => ratio, () => untouched);
      camera.resize({ width: 1440, height: 900 });
      return camera;
    });
    const figure: Extent = [-1857, -414, -1849, -406];
    const { start, most } = lent.lend(closestAt(untouched, middleOf(figure)));
    lent.frame(start(), figure, 1, most);
    own.flyTo([-2053, -610, -1653, -210], 0);
    own.zoom(1000, 720, 450, false);
    expect(lent.view.scale).toBeCloseTo(own.view.scale, 6);
    // A painting of its own can be seen from as close as that allows.
    lent.frame(start(), figure, 1, lent.lend(closestAt(untouched, middleOf(figure), 20)).most);
    expect(lent.view.scale / own.view.scale).toBeCloseTo(20 / 10.24, 6);
    // What fills the stage from farther off is shown whole.
    lent.frame(start(), WORLD, 1, most);
    expect(lent.view.scale).toBeLessThan(own.view.scale / 10);
  });

  it('enlarges a painted place further than the wilds', () => {
    const [place, wilds] = [at(1000, 800), at(1000, 800)];
    place.flyTo(CAPITAL, 0);
    wilds.flyTo([900, -4500, 1500, -3900], 0);
    for (const camera of [place, wilds]) camera.zoom(1000, 500, 400, false);
    expect(place.view.scale).toBeGreaterThan(wilds.view.scale * 4);
  });

  it('comes as close to the changed land as that is painted', () => {
    /** Around the back of the deer that sleeps there. */
    const back: Extent = [4900, 1700, 6300, 2700];
    const [before, after] = [untouched, changedBy(['deer'])].map((land) => {
      const camera = createCamera(() => 2, () => land);
      camera.resize({ width: 1000, height: 800 });
      camera.flyTo(back, 0);
      camera.zoom(1000, 500, 400, false);
      return camera.view.scale;
    });
    expect(after).toBeGreaterThan(before * 3);
  });

  it('shows any stretch of the way from a view to some ground, which begins at that very view', () => {
    const [camera, there] = [at(1000, 800), at(1000, 800)];
    camera.flyTo(WORLD, 0);
    there.flyTo(CAPITAL, 0);
    const from = camera.view;
    camera.frame(from, CAPITAL, 1, Infinity);
    expect(camera.view.scale).toBeCloseTo(there.view.scale, 6);
    camera.frame(from, CAPITAL, 0.5, Infinity);
    expect(camera.view.scale).toBeGreaterThan(from.scale);
    expect(camera.view.scale).toBeLessThan(there.view.scale);
    camera.frame(from, CAPITAL, 0, Infinity);
    expect(camera.view).toBe(from);
  });

  it('flies, then rests where it was sent', () => {
    const camera = at(1000, 800);
    camera.flyTo(WORLD, 0);
    camera.flyTo(CAPITAL);
    expect(camera.moving).toBe(true);
    for (let now = 0; now <= 3000; now += 16) camera.step(now, 0.016);
    expect(camera.moving).toBe(false);
    expect(camera.view.east).toBeCloseTo(-10, 0);
    expect(camera.view.north).toBeCloseTo(-250, 0);
  });

  it('never shows what lies above the scroll while it flies up', () => {
    const camera = at(1000, 800);
    camera.flyTo(CAPITAL, 0);
    camera.flyTo([550, 11_990, 970, 12_410]);
    for (let now = 0; now <= 3000; now += 16) {
      camera.step(now, 0.016);
      expect(camera.view.north + 400 / camera.view.scale).toBeLessThanOrEqual(12_678 + 1e-6);
    }
    expect(camera.view.north).toBeCloseTo(12_200, 0);
  });

  it('holds the framed area when the stage changes size', () => {
    const camera = at(1000, 800);
    camera.flyTo(CAPITAL, 0);
    camera.resize({ width: 500, height: 800 });
    expect(camera.view.scale).toBeCloseTo(500 / 260, 3);
  });

  describe('while the stage goes to another size', () => {
    const [MINI, FULL] = [{ width: 384, height: 304 }, { width: 1440, height: 900 }];
    const [BESIDE_TOOLS, BESIDE_TALE] = [{ left: 0, right: 48, bottom: 0 }, { left: 648, right: 84, bottom: 0 }];
    const part = (share: number) => ({ width: MINI.width + (FULL.width - MINI.width) * share, height: MINI.height + (FULL.height - MINI.height) * share });
    const mini = () => {
      const camera = createCamera(() => 2, () => untouched);
      camera.resize(MINI, BESIDE_TOOLS);
      return camera;
    };

    it('takes every spot of the framed area to its new place in a straight line', () => {
      const camera = mini();
      camera.flyTo(CAPITAL, 0);
      const spots = [[-10, -250], [40, -300], [-90, -200]] as const;
      const before = spots.map(camera.at);
      camera.resize(FULL, BESIDE_TALE, MINI);
      expect(spots.map(camera.at)).toEqual(before);
      const ways = [0.25, 0.5, 0.75, 1].map((share) => {
        camera.grow(share);
        return spots.map(camera.at);
      });
      expect(camera.growing).toBe(false);
      for (const [index, [x, y]] of before.entries()) {
        const [endX, endY] = ways[3][index];
        for (const [step, share] of [0.25, 0.5, 0.75].entries()) {
          expect(ways[step][index][0]).toBeCloseTo(x + (endX - x) * share, 6);
          expect(ways[step][index][1]).toBeCloseTo(y + (endY - y) * share, 6);
        }
      }
      expect(ways[3][0][0]).toBeCloseTo(648 + (1440 - 648 - 84) / 2, 6);
    });

    it('shows the ground the reader has moved to, and the same again on the way back', () => {
      const camera = mini();
      camera.flyTo(CAPITAL, 0);
      camera.zoom(0.3, undefined, undefined, false);
      camera.pan(120, -40);
      const moved = camera.view;
      camera.resize(FULL, undefined, MINI);
      camera.grow(1);
      expect(camera.view.scale / moved.scale).toBeCloseTo(900 / 304, 6);
      camera.resize(MINI, undefined, FULL);
      camera.grow(1);
      expect(camera.view.east).toBeCloseTo(moved.east, 6);
      expect(camera.view.north).toBeCloseTo(moved.north, 6);
      expect(camera.view.scale).toBeCloseTo(moved.scale, 6);
    });

    it('enlarges no spot further than its painting allows', () => {
      const camera = mini();
      camera.flyTo([-900, -3600, -300, -3000], 0);
      camera.zoom(1000, undefined, undefined, false);
      const { scale } = camera.view;
      camera.resize(FULL, undefined, MINI);
      camera.grow(1);
      expect(camera.view.scale).toBeCloseTo(scale, 6);
    });

    describe('from a stage that may not come so close', () => {
      const HELD = { ...BESIDE_TOOLS, closest: 1.28 };
      const [FREE, SHARE] = [{ left: 0, right: 0, bottom: 0 }, FULL.height / MINI.height];
      const held = () => {
        const camera = createCamera(() => 2, () => untouched);
        camera.resize(MINI, HELD);
        return camera;
      };

      it.each<[string, (camera: ReturnType<typeof held>) => void]>([
        ['a wheel', (camera) => { camera.zoom(1000, undefined, undefined, false); }],
        ['its slider', (camera) => { camera.approach(1); }],
        ['a visit', (camera) => { camera.flyTo([-60, -300, 40, -200], 0); }],
      ])('stops there when %s brings it closer', (_, bring) => {
        const camera = held();
        camera.flyTo([-300, -540, 280, 40], 0);
        expect(camera.nearness).toBeLessThan(1);
        bring(camera);
        expect(camera.view.scale).toBeCloseTo(HELD.closest, 6);
        expect(camera.nearness).toBeCloseTo(1, 6);
      });

      it('grows with the stage beyond that', () => {
        const camera = held();
        camera.flyTo(CAPITAL, 0);
        camera.zoom(1000, undefined, undefined, false);
        camera.resize(FULL, { ...FREE, right: 48 * SHARE }, MINI);
        camera.grow(1);
        expect(camera.view.scale).toBeCloseTo(HELD.closest * SHARE, 6);
      });

      it('gives a larger stage its own closeness back', () => {
        const camera = at(FULL.width, FULL.height);
        camera.flyTo(CAPITAL, 0);
        camera.zoom(1000, undefined, undefined, false);
        const close = camera.view;
        camera.resize(MINI, HELD, FULL);
        camera.grow(1);
        expect(camera.view.scale).toBeCloseTo(HELD.closest, 6);
        camera.resize(FULL, FREE, MINI);
        camera.grow(1);
        expect(camera.view.scale).toBeCloseTo(close.scale, 6);
        expect(camera.view.east).toBeCloseTo(close.east, 6);
      });
    });

    it('goes on from where it is when it is sent back halfway', () => {
      const camera = mini();
      camera.flyTo(CAPITAL, 0);
      const start = camera.view;
      camera.resize(FULL, BESIDE_TALE, MINI);
      camera.grow(0.4);
      const halfway = camera.view;
      camera.resize(MINI, BESIDE_TOOLS, part(0.4));
      expect(camera.view).toEqual(halfway);
      camera.grow(1);
      expect(camera.view.scale).toBeCloseTo(start.scale, 6);
      expect(camera.view.east).toBeCloseTo(start.east, 6);
    });

    describe.each([['grows', MINI, FULL], ['shrinks', FULL, MINI]])('when it %s', (_, from, to) => {
      const halfway = () => {
        const camera = createCamera(() => 2, () => untouched);
        camera.resize(from);
        camera.flyTo(CAPITAL, 0);
        camera.zoom(2, undefined, undefined, false);
        camera.resize(to, undefined, from);
        camera.grow(0.5);
        return camera;
      };
      const spot = [-20, -240] as const;

      it('keeps the ground under a finger that drags it', () => {
        const camera = halfway();
        const [x, y] = camera.at(spot);
        camera.pan(60, -30);
        camera.grow(0.5);
        expect(camera.at(spot)[0]).toBeCloseTo(x + 60, 6);
        expect(camera.at(spot)[1]).toBeCloseTo(y - 30, 6);
      });

      it('keeps the ground under the pointer that zooms', () => {
        const camera = halfway();
        const [x, y] = camera.at(spot);
        const { scale } = camera.view;
        camera.zoom(1.2, x, y, false);
        camera.grow(0.5);
        expect(camera.view.scale / scale).toBeCloseTo(1.2, 6);
        expect(camera.at(spot)[0]).toBeCloseTo(x, 6);
        expect(camera.at(spot)[1]).toBeCloseTo(y, 6);
      });
    });

    it.each<[string, (camera: ReturnType<typeof mini>, home: () => View) => void]>([
      ['is sent elsewhere', (camera) => { camera.flyTo(HEAVEN); }], ['comes back from a wonder', (camera, home) => { camera.flyBack(home); }],
    ])('sets out from what the stage shows halfway when it %s', (_, sends) => {
      const camera = mini();
      // Its breadth fills the small stage, and not what the inscription leaves of the large one.
      const shot: Extent = [-400, -400, 400, -100];
      const { home, most } = camera.lend(Infinity);
      camera.frame(home(), shot, 1, most);
      camera.resize(FULL, BESIDE_TALE, MINI);
      camera.frame(home(), shot, 1, most);
      camera.grow(0.5);
      const [before, size] = [camera.view, camera.size];
      const staysSo = () => {
        expect(camera.size).toEqual(size);
        expect(camera.view.scale / before.scale).toBeCloseTo(1, 6);
        expect((camera.view.east - before.east) * before.scale).toBeCloseTo(0, 6);
        expect((camera.view.north - before.north) * before.scale).toBeCloseTo(0, 6);
      };
      sends(camera, home);
      staysSo();
      camera.step(0, 0.016);
      camera.grow(0.5);
      staysSo();
    });

    it('takes a last sliver of the way as any other', () => {
      const camera = mini();
      camera.resize(FULL, undefined, MINI);
      camera.grow(0.9999);
      camera.resize(FULL, undefined, part(0.9999));
      camera.grow(0);
      expect(camera.view.scale).toBeCloseTo(camera.bound.scale, 4);
      camera.grow(1);
      expect(camera.growing).toBe(false);
    });

    it('flies on while the window is drawn through many sizes', () => {
      const camera = at(1000, 800);
      camera.flyTo(CAPITAL, 1000);
      camera.step(0, 0.016);
      for (let width = 999; width >= 972; width -= 1) camera.resize({ width, height: 800 });
      camera.step(500, 0.016);
      expect(camera.moving).toBe(true);
      camera.step(1000, 0.016);
      expect(camera.moving).toBe(false);
      const { east, north, scale } = camera.view;
      expect([east, north, scale]).toEqual([-10, -250, 800 / 260]);
    });

    it('flies on without a jump, to where the new size has room', () => {
      const camera = mini();
      camera.flyTo(CAPITAL, 1000);
      camera.step(0, 0.016);
      camera.step(400, 0.016);
      const before = camera.view;
      camera.resize(FULL, BESIDE_TALE, MINI);
      camera.step(400, 0);
      camera.grow(1e-6);
      expect(camera.view.scale / before.scale).toBeCloseTo(1, 3);
      expect((camera.view.east - before.east) * before.scale).toBeCloseTo(0, 1);
      camera.step(1000, 0.016);
      camera.grow(1);
      expect(camera.moving).toBe(false);
      expect(camera.at([-10, -250])[0]).toBeCloseTo(648 + (1440 - 648 - 84) / 2, 0);
    });
  });

  it('shows nothing but the immortal realm on a wide stage', () => {
    const camera = at(1600, 1000);
    camera.flyTo(HEAVEN, 0);
    expect(camera.view.north - 500 / camera.view.scale).toBeGreaterThan(REALM_BORDER);
  });

  it('frames an area in what the inscription leaves free', () => {
    const camera = at(1600, 1000);
    camera.resize({ width: 1600, height: 1000 }, { left: 650, right: 84, bottom: 0 });
    camera.flyTo(CAPITAL, 0);
    const [middle] = camera.at([-10, -250]);
    expect(middle).toBeCloseTo(650 + (1600 - 650 - 84) / 2, 0);
    expect(camera.view.scale).toBeCloseTo((1600 - 650 - 84) / 260, 2);
  });

  it('spans the whole zoom between 0 and 1', () => {
    const camera = at(1000, 800);
    camera.flyTo(CAPITAL, 0);
    for (const nearness of [0, 0.5, 1]) {
      camera.flyTo(CAPITAL, 0);
      camera.approach(nearness);
      expect(camera.nearness).toBeCloseTo(nearness, 1);
    }
  });
});

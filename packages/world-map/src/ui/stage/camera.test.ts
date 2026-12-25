import { describe, expect, it } from 'vitest';
import type { Extent } from '@daoyuan/world-map/atlas';
import { SCROLL } from '../art/index';
import { createCamera, flightPath, HEAVEN, levelAt, REALM_BORDER, WORLD } from './camera';

const CAPITAL: Extent = [-140, -380, 120, -120];

function at(width: number, height: number, ratio = 2) {
  const camera = createCamera(ratio);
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

  it('enlarges a painted place further than the wilds', () => {
    expect(levelAt(0, -283)).toBe(7);
    expect(levelAt(-600, -3300)).toBe(4);
    const [place, wilds] = [at(1000, 800), at(1000, 800)];
    place.flyTo(CAPITAL, 0);
    wilds.flyTo([-900, -3600, -300, -3000], 0);
    for (const camera of [place, wilds]) camera.zoom(1000, 500, 400, false);
    expect(place.view.scale).toBeGreaterThan(wilds.view.scale * 4);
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

  it('eases to the framed area while a visible stage changes size', () => {
    const camera = at(1000, 800);
    camera.flyTo(CAPITAL, 0);
    const before = camera.view;
    camera.resize({ width: 500, height: 800 }, { eased: true });
    expect(camera.view).toBe(before);
    for (let now = 0; now <= 3000; now += 16) camera.step(now, 0.016);
    expect(camera.moving).toBe(false);
    expect(camera.view.scale).toBeCloseTo(500 / 260, 3);
  });

  it('ends a flight where the stage has room for it by then', () => {
    const camera = at(176, 56);
    camera.flyTo(WORLD, 0);
    camera.flyTo(CAPITAL, 1000);
    camera.step(0, 0.016);
    camera.resize({ width: 384, height: 304 });
    camera.step(1000, 0.016);
    expect(camera.moving).toBe(false);
    expect(camera.view.scale).toBeCloseTo(304 / 260, 3);
  });

  it('shows nothing but the immortal realm on a wide stage', () => {
    const camera = at(1600, 1000);
    camera.flyTo(HEAVEN, 0);
    expect(camera.view.north - 500 / camera.view.scale).toBeGreaterThan(REALM_BORDER);
  });

  it('frames an area in what the inscription leaves free', () => {
    const camera = at(1600, 1000);
    camera.resize({ width: 1600, height: 1000 }, { margins: { left: 650, right: 84, bottom: 0 } });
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

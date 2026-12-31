import { describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { SITES } from '../art/sites';
import { BEACONS, LIVING, weatherAt } from './atmosphere';

const shapes = (east: number, north: number) => weatherAt(east, north).map(({ motes }) => motes.shape);

describe('LIVING', () => {
  it('names a land or a place for every layer', () => {
    const known = new Set([...LANDS, ...PLACES].map(({ id }) => id));
    expect(Object.keys(LIVING).filter((id) => !known.has(id))).toEqual([]);
  });

  it('gives every place and immortal domain a motion of its own', () => {
    expect(Object.keys(SITES).filter((id) => !LIVING[id]?.length)).toEqual([]);
  });

  it('draws painted light where its place is, though a road may come from beyond', () => {
    for (const [id, layers] of Object.entries(LIVING)) {
      const [east, north, half] = SITES[id].view;
      for (const layer of layers) {
        const lines = layer.kind === 'vein' ? layer.paths : layer.kind === 'fire' ? [layer.skyline] : layer.kind === 'dial' ? [layer.rings] : [];
        const comes = (line: (typeof lines)[number], halves: number) => line.some(([x, y]) => Math.max(Math.abs(x - east), Math.abs(y - north)) < half * halves);
        if (lines.length > 0) expect(lines.some((line) => comes(line, 1.12)), id).toBe(true);
        for (const line of lines) expect(comes(line, 3), `${id} at ${line[0]}`).toBe(true);
      }
    }
  });

  it('nests the rings of every array, each around the one before it', () => {
    const dials = Object.values(LIVING).flat().filter((layer) => layer.kind === 'dial');
    expect(dials.length).toBeGreaterThan(0);
    for (const { rings } of dials) {
      for (const [index, [east, north, across, up]] of rings.entries()) {
        const inner = rings[index - 1];
        if (!inner) continue;
        expect(across - Math.abs(east - inner[0])).toBeGreaterThan(inner[2]);
        expect(up - Math.abs(north - inner[1])).toBeGreaterThan(inner[3]);
      }
    }
  });
});

describe('BEACONS', () => {
  it('lights a star for every place', () => {
    expect(BEACONS).toHaveLength(Object.keys(SITES).length);
  });
});

describe('weatherAt', () => {
  it('snows in the north, blows sand in the west and leaves the sea alone', () => {
    expect(shapes(0, 3000)).toEqual(['snow']);
    expect(shapes(-3000, 0)).toEqual(['sand']);
    expect(weatherAt(-5200, -4000)).toEqual([]);
  });

  it('thins out towards a border', () => {
    const [[inland], [border]] = [weatherAt(0, 0), weatherAt(1400, 0)];
    expect(inland.amount).toBe(1);
    expect(border.amount).toBeGreaterThan(0);
    expect(border.amount).toBeLessThan(0.5);
  });
});

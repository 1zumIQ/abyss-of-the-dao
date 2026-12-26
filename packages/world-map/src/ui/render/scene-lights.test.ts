import { describe, expect, it } from 'vitest';
import { BEACONS } from '../life/atmosphere';
import { lookAt } from './look';
import { lengthOf } from './pipelines';
import { beaconsIn } from './scene-lights';

const ROW = lengthOf('beacon');

/** How wide the lights of the mortal world are at so many CSS pixels per 亿里, one by one. */
function lightsAt(scale: number, { ratio = 2, chosen = [], drawn = () => 0 }: { ratio?: number; chosen?: string[]; drawn?: (id: string) => number } = {}) {
  const rows = beaconsIn({ look: lookAt({ east: 0, north: 0, scale }, { width: 1440 * ratio, height: 900 * ratio, ratio }), clock: 100, chosen: new Set(chosen) }, drawn);
  return Array.from({ length: rows.length / ROW }, (_, light) => rows[light * ROW + 2] / ratio);
}

describe('beaconsIn', () => {
  it('lights every place from afar, but for the chosen one, which keeps its mark', () => {
    expect(lightsAt(0.1)).toHaveLength(BEACONS.length);
    expect(lightsAt(0.1, { chosen: ['kunlun'] })).toHaveLength(BEACONS.length - 1);
  });

  it('leaves none under the marks of a closer view', () => {
    expect([0.3, 1.28, 8].map((scale) => lightsAt(scale))).toEqual([[], [], []]);
  });

  it('shrinks the lights with the land on the way out, equally on both screens', () => {
    const [whole, closer] = [0.05, 0.2].map((scale) => lightsAt(scale));
    expect(whole).toHaveLength(BEACONS.length);
    expect(whole).toEqual(lightsAt(0.05, { ratio: 1 }));
    for (const [index, width] of whole.entries()) {
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThan(closer[index] / 2);
    }
  });

  it('draws them together into points on the way there', () => {
    const [whole, half, last] = [0.2, 0.24, 0.259].map((scale) => lightsAt(scale));
    for (const [light, width] of half.entries()) {
      expect(width).toBeLessThan(whole[light]);
      expect(width).toBeGreaterThan(last[light]);
    }
    expect(Math.max(...last)).toBeLessThan(12);
  });

  it('draws out the one the reader points at', () => {
    const [rest, pointed] = [lightsAt(0.1), lightsAt(0.1, { drawn: (id) => Number(id === BEACONS[3].id) })];
    expect(pointed.flatMap((width, light) => (width > rest[light] ? [light] : []))).toEqual([3]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Point } from '@daoyuan/world-map/atlas';
import { GLINTS } from '../render/contract';
import { LIVING } from './atmosphere';
import { reachOf, surgeAt, type Living, type Surge } from './living';
import { flashesOf, strikesAt } from './storm';

/** The seconds that are watched. */
const WATCHED = 900;
/** The share of the picture above which a light is more than a trace: less than half of what the web guidelines call large. */
const TRACE = 0.01;
/** A picture is this much wider than it is high. */
const WIDE = 1.6;

/** A light that comes up at a moment: where it falls, and half its width and height, in 亿里. */
type Light = Readonly<{ start: number; at: Point; half: Point }>;

/** How much of its size a patch lights at a time: a swell is a ring, and only paint of its colour answers. */
const lit = (look: string) => (look === 'swell' ? 0.45 : 0.7);

function groundOf(layer: Living): readonly Omit<Light, 'start'>[] {
  switch (layer.kind) {
    case 'patch': return [{ at: layer.at, half: [(layer.size[0] / 2) * lit(layer.look), (layer.size[1] / 2) * lit(layer.look)] }];
    case 'dial': return layer.rings.slice(-1).map(([east, north, across, up]) => ({ at: [east, north], half: [across, up] }));
    // One light starts on every line, as long as its tail.
    case 'vein': return layer.paths.map(([at]) => ({ at, half: [layer.tail / 2, layer.halo ?? layer.width / 2] }));
    default: return [];
  }
}

function startsOf(surge: Surge): readonly number[] {
  const starts = Array.from({ length: WATCHED * 2 }, (_, index) => index / 2 - surgeAt(surge, index / 2)[0]);
  return starts.filter((start, index) => start > 0 && (index === 0 || start - starts[index - 1] > 0.01));
}

const LAYERS = Object.values(LIVING).flat();
const surges = LAYERS.flatMap((layer) => ('surge' in layer && layer.surge ? startsOf(layer.surge) : []).flatMap((start) => groundOf(layer).map((ground): Light => ({ ...ground, start }))));

const watched = Array.from({ length: WATCHED * 20 }, (_, index) => flashesOf(strikesAt(index / 20)).map((flash) => ({ ...flash, clock: index / 20 }))).flat();
const strikes = watched.filter(({ at, clock }, index) => !watched.slice(Math.max(0, index - 12), index).some((other) => other.at.join() === at.join() && other.clock < clock))
  .map(({ at, radius, clock }): Light => ({ start: clock, at, half: [radius * 0.65, radius * 0.65] }));

/** How much of a picture so many 亿里 high a light covers. */
function shareOf({ at, half }: Light, middle: Point, high: number): number {
  const shown = (axis: 0 | 1, size: number) => Math.max(0, Math.min(at[axis] + half[axis], middle[axis] + size / 2) - Math.max(at[axis] - half[axis], middle[axis] - size / 2)) / size;
  return (Math.PI / 4) * shown(0, high * WIDE) * shown(1, high);
}

describe('all the light of a view together', () => {
  const lights = [...surges, ...strikes].sort((a, b) => a.start - b.start);

  it('never flashes more than twice in any second, wherever a reader looks and however close', () => {
    expect(strikes.length).toBeGreaterThan(WATCHED / 2);
    const middles = LAYERS.filter((layer) => layer.kind === 'storm' || ('surge' in layer && layer.surge)).map((layer) => reachOf(layer).at);
    const tooMany = middles.flatMap((middle) => [45, 90, 180, 360, 720, 1440, 2880, 10_000].filter((high) => {
      const shown = lights.filter((light) => shareOf(light, middle, high) > TRACE);
      // Lights that come up together are one flash.
      const flashes = shown.filter(({ start }, index) => index === 0 || start - shown[index - 1].start > 0.05);
      return flashes.some(({ start }, index) => flashes[index + 2]?.start - start <= 1);
    }).map((high) => `${high} 亿里 around ${middle}`));
    expect(tooMany).toEqual([]);
  });

  it('lets no two glints come up within a second of each other, except too far apart to be more than traces', () => {
    const { block, stride, round } = GLINTS;
    const turns = Array.from({ length: block * block }, (_, seat) => ((stride * seat) % (block * block)) / (block * block)).sort((a, b) => a - b);
    expect(new Set(turns).size).toBe(block * block);
    expect(Math.min(...turns.slice(1).map((turn, index) => turn - turns[index]), 1 - turns[turns.length - 1]) * round).toBeGreaterThan(1);
  });
});

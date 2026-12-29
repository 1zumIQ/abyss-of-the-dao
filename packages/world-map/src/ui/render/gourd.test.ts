import { describe, expect, it } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { GOURD } from '../art/gourd';
import { changedBy } from '../art/lands';
import { GOURD_PICTURES } from '../art/pictures';
import type { Mesh } from './device';
import { createGourd } from './gourd';
import { lookAt } from './look';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const stage = { width: 1440, height: 900 };

/** Everything the scene draws at a moment, with only those of its pictures there that have come so far. */
function drawnWith(come: (key: string) => boolean) {
  const gourd = createGourd({
    mesh: () => mesh, quad: mesh, rectangle: mesh, blank: texture, show: ({ key }) => come(key) ? { texture, since: -1000, clock: 0 } : undefined,
    surroundings: { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture },
    films: { show: () => undefined },
  }, false);
  return (clock: number, since?: number) => {
    const drawn: string[] = [];
    const [east, north] = GOURD.spot;
    gourd.paint?.(((command) => { drawn.push(command.pipeline); }) as Draw, {
      stage, look: lookAt({ east, north, scale: 30 }, { ...stage, ratio: 2 }), now: clock * 1000, clock, pointed: null, pointer: null, changed: changedBy([]), ...AT_REST, awake: since === undefined ? {} : { gourd: since }, pressed: {},
    }, [], 0);
    return drawn;
  };
}

describe('the clearing at 灵墟宗', () => {
  it('stays as it is after a press until the drawings of the scene have come', () => {
    const [waiting, ready] = [drawnWith((key) => key !== GOURD_PICTURES.play.key), drawnWith(() => true)];
    const rest = waiting(10);
    expect(rest).toContain('beast');
    expect(waiting(11, .4)).toEqual(rest);
    expect(ready(11, .4)).not.toEqual(rest);
  });
});

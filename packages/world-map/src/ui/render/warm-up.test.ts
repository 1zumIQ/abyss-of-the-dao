import { describe, expect, it } from 'vitest';
import type { Device, Mesh, Texture } from './device';
import type { TargetName } from './pipelines';
import type { Draw } from './recorder';
import { createWarmUp } from './warm-up';

const TARGETS = ['ground', 'canvas', 'signs'] as const satisfies readonly TargetName[];
const BLANK: Texture = { release() {} };

/** Goes through frames that take so long after a shader was drawn with, and tells what was drawn when and on what. */
function warmed(names: Parameters<ReturnType<typeof createWarmUp>['ask']>[0], { stall = 8, frames = 40, ready = () => true }: Readonly<{ stall?: number; frames?: number; ready?: Device['ready'] }> = {}) {
  const made: Float32Array[] = [];
  const warmUp = createWarmUp({ ready, mesh: (...rows) => { for (const row of rows) if (row?.data) made.push(row.data); return { kind: 'mesh' } satisfies Mesh; } }, {}, BLANK);
  const drawn: { pipeline: string; on: TargetName; at: number }[] = [];
  for (let [frame, now] = [0, 0]; frame < frames; frame += 1) {
    const before = drawn.length;
    warmUp.ask(names);
    warmUp.turn(now);
    for (const on of TARGETS) warmUp.paint(on, ((call) => { drawn.push({ pipeline: call.pipeline, on, at: now }); }) as Draw, now);
    now += drawn.length > before ? stall : 8;
  }
  return { drawn, made };
}

describe('createWarmUp', () => {
  it('rests for a moment only after the page was out of sight', () => {
    const { drawn: [first, second] } = warmed(['arms', 'wakes'], { stall: 600_000, frames: 100 });
    expect(second.at - first.at - 600_000).toBeLessThan(1000);
  });

  it('gives up what nobody asks for any longer', () => {
    const drawn: string[] = [];
    const warmUp = createWarmUp({ ready: () => true, mesh: () => ({ kind: 'mesh' }) }, {}, BLANK);
    const frame = (now: number, names: Parameters<typeof warmUp.ask>[0]) => {
      warmUp.ask(names);
      warmUp.turn(now);
      if (warmUp.on) warmUp.paint(warmUp.on, ((call) => { drawn.push(call.pipeline); }) as Draw, now);
    };
    frame(0, ['kun', 'tide', 'water']);
    for (const now of [100, 300, 500, 700]) frame(now, ['arms', 'wakes']);
    expect(drawn).toEqual(['kun', 'arms', 'wakes']);
  });

  it('asks the driver nothing more once all is warm', () => {
    let asked = 0;
    const names = ['arms', 'wakes'] as const;
    const { drawn } = warmed(names, { frames: 40, ready: () => { asked += 1; return true; } });
    const { drawn: later } = warmed(names, { frames: 400, ready: () => { asked -= 1; return true; } });
    expect([drawn.length, later.length, asked]).toEqual([2, 2, 0]);
  });

  it('draws with each shader once, in the order in which they are needed, on what it is made for', () => {
    const { drawn } = warmed(['arms', 'bared', 'loginVoid']);
    expect(drawn.map(({ pipeline, on }) => [pipeline, on])).toEqual([['arms', 'canvas'], ['bared', 'ground'], ['loginVoid', 'signs']]);
  });

  it('leaves nothing to be seen, for all corners fall on one spot', () => {
    const { made } = warmed(['arms', 'wakes']);
    expect(made.flatMap((data) => [...data]).every((number) => number === 0)).toBe(true);
  });

  it('leaves the page to itself for as long as the driver held it up', () => {
    const { drawn: [first, second] } = warmed(['arms', 'wakes', 'gates'], { stall: 200 });
    expect(second.at - first.at).toBeGreaterThanOrEqual(400);
  });

  it('goes on with the next one while the driver still makes another', () => {
    const { drawn } = warmed(['arms', 'wakes'], { ready: (name) => name !== 'arms' });
    expect(drawn.map(({ pipeline }) => pipeline)).toEqual(['wakes']);
  });
});

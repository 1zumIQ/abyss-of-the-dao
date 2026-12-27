import { describe, expect, it } from 'vitest';
import { SHEETS } from '../art/index';
import { MANNER } from './contract';
import { createCutouts } from './cutouts';
import type { Device } from './device';
import { lookAt } from './look';
import { lengthOf } from './pipelines';

const texture = { release() {} };
const LENGTH = lengthOf('piece');

describe('createCutouts', () => {
  const cutouts = createCutouts({ mesh: () => ({ kind: 'mesh' }) } as Partial<Device> as Device, { grainMap: texture, blank: texture });

  // What lies outside is not painted over when it has moved on, and would leave a trail.
  it.each(SHEETS.map((sheet) => [sheet.key, sheet] as const))('knows where the pieces of %s are, however far they have moved and turned', (_, sheet) => {
    const [east, north, half] = sheet.at;
    const look = lookAt({ east, north, scale: 800 / half }, { width: 1600, height: 1600, ratio: 1 });
    const outside: string[] = [];
    for (const clock of [0, 3, 41, 4000]) {
      const { both, within } = cutouts.lay({ sheet, texture, opacity: 1, settled: 1, age: clock }, { look, clock, now: 0, seconds: 0, pan: [0, 0], pointed: null, woken: new Map(), beast: { land: 'untouched' }, moving: false, stage: { width: 1, height: 1 }, signage: { signs: [], grown: 0, mini: false, small: false, told: null }, chosen: new Set(), passing: false });
      for (let index = 0; index < both.length / LENGTH; index += 1) {
        const [, , , , left, top, width, height, x, y, , , moveEast, moveNorth, tilt, flat, root, tip] = both.subarray(index * LENGTH);
        // A disc seen from the side turns in a plane of its own, not in that of the canvas.
        if (flat !== 1) continue;
        // A chain stays where it is held.
        const moves = both[index * LENGTH + 24] === MANNER.stretches ? 0 : 1;
        const [west, south, eastern, northern] = within[index];
        for (const [cornerX, cornerY] of [[left, top], [left + width, top], [left, top - height], [left + width, top - height]]) {
          for (const turn of [tilt + root, tilt + tip]) {
            const [across, up] = [cornerX - x, cornerY - y];
            const [atX, atY] = [x + across * Math.cos(turn) - up * Math.sin(turn) + moveEast * moves, y + across * Math.sin(turn) + up * Math.cos(turn) + moveNorth * moves];
            if (atX < west || atX > eastern || atY < south || atY > northern) outside.push(`piece ${index} at ${clock}: ${atX}, ${atY}`);
          }
        }
      }
    }
    expect(outside).toEqual([]);
  });
});

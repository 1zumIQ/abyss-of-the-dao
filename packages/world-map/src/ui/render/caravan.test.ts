import { expect, it } from 'vitest';
import { atPass } from '../art/caravan';
import { caravanAt } from '../life/caravan';
import { createCaravan } from './caravan';
import { lookAt } from './look';

it('trades the two positions and keeps the camels eastbound and their shadow westbound', () => {
  const before = caravanAt(5, 105);
  const tap = { at: 105, travel: before.travel };
  const after = (seconds: number) => caravanAt(5 + seconds, 105 + seconds, tap);
  const first = Array.from({ length: 120 }, (_, i) => after(i / 60)).find(({ changing }) => !changing)!;
  // At most one frame's travel since they stood on the other set of tracks.
  expect(Math.abs(first.body.middle[0] - before.shadow.middle[0])).toBeLessThan(1);
  expect(Math.abs(first.shadow.middle[0] - before.body.middle[0])).toBeLessThan(1);
  expect(after(3).body.middle[0]).toBeGreaterThan(first.body.middle[0]);
  expect(after(3).shadow.middle[0]).toBeLessThan(first.shadow.middle[0]);
});

it('takes a tap only on visible shadow ink in the last painted frame', () => {
  const texture = { release() {} };
  const caravan = createCaravan({ mesh: () => ({ kind: 'mesh' }), ready: () => true }, { scene: texture, grainMap: texture, air: texture, front: texture });
  const paint = (clock: number, scale = 16) => {
    const look = lookAt({ east: -1587, north: 106.4, scale }, { width: 1032, height: 444, ratio: 1 });
    caravan.paint(() => {}, { look, clock, passing: false, moving: false });
  };
  const tap = (x: number, y: number) => caravan.onShadow(atPass(x, y), 2 / 16);
  paint(0);
  paint(3.8);
  expect(tap(766, 539)).toBeUndefined(); // The hoof behind the rock.
  paint(5.1);
  expect(tap(698, 511)).toBeDefined(); // The shadow under the pennant.
  expect(tap(743, 526)).toBeUndefined(); // Open sand below the rope.
  expect(tap(1080, 444)).toBeUndefined(); // The pack itself.
  paint(5.2, 1);
  expect(tap(698, 511)).toBeUndefined();
});

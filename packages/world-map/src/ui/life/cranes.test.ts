import { expect, it } from 'vitest';
import { cranesAt } from './cranes';

it('drops the fruit through the moving basket mouth without changing a step, from either turn or the low pass', () => {
  for (const tap of [1.6, 3.7, 6, 7.6, 9.5, 12.6, 13.8]) {
    const frames = Array.from({ length: 121 }, (_, i) => cranesAt(tap + i / 60, i / 60));
    // Check the last stretch in the air, before the fruit can be carried along by the basket.
    const arrival = frames.find(({ herb, walker }) => walker.rim[1] - herb.at[1] < 9);
    expect(arrival, `tap at ${tap}`).toBeDefined();
    expect(Math.abs(arrival!.herb.at[0] - arrival!.walker.rim[0])).toBeLessThan(7);
    expect(frames[120].walker).toEqual(cranesAt(tap + 2).walker);
  }
});

import { expect, it } from 'vitest';
import { channelLevels } from './packing';

it('preserves whole four-pixel blocks for every aligned channel width up to 8192 pixels', () => {
  // For example, the sunset sheet's 1536 px channels can shrink to 12 px.
  // Halving again would copy three padded channels (24 px) into a 20 px row.
  for (let width = 4; width <= 8192; width += 4) {
    const last = width / 2 ** (channelLevels(width) - 1);
    expect(last % 8, `Last level of a ${width} px channel must contain an odd number of blocks`).toBe(4);
  }
});

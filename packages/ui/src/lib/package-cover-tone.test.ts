import { expect, it } from 'vitest';

import { packageCoverTone } from './package-cover-tone';

// The tones people already see on these packages' cards; a changed hash would recolour every placeholder.
it.each([
  ['dlc:daoyuan.title_only', '#302719'],
  ['dlc:c', '#1f2d32'],
  ['dlc:daoyuan.snow', '#31242d'],
  ['mod:qingfeng.cloud_sect', '#252d21'],
])('keeps the tone of %j', (packageId, background) => {
  expect(packageCoverTone(packageId).background).toBe(background);
});

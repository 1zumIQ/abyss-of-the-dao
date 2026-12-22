import { expect, it } from 'vitest';

import { identityTone } from './identity-tone';

// The tones people already see beside these accounts; a changed hash would recolour every avatar.
it.each([
  ['', 'gold'],
  ['a', 'jade'],
  ['b', 'ink'],
  ['青云宗', 'ink'],
  ['𠮷田', 'gold'],
  ['publisher-2', 'jade'],
])('keeps the tone of %j', (key, tone) => {
  expect(identityTone(key)).toBe(tone);
});

import { expect, it } from 'vitest';

import { formatDepthRange } from './format-depth-range';

it.each([
  [{ minDepth: null, maxDepth: null }, 'en', 'Unlimited ~ Unlimited'],
  [{ minDepth: -1, maxDepth: 0 }, 'zh', '不限 ~ 0'],
  [{ minDepth: 0, maxDepth: 4 }, 'en', '0 ~ 4'],
] as const)('writes the depth range %o in %s', (range, locale, text) => {
  expect(formatDepthRange(range, locale)).toBe(text);
});

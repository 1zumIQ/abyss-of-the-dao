import { translate } from '@daoyuan/i18n/core';
import { expect, it } from 'vitest';

import { contentPresentationMessages } from './content-presentation-messages';
import { regexEffectLabel } from './regex-facts';

it.each([
  [true, false, 'effect.display'],
  [false, true, 'effect.prompt'],
  [true, true, 'effect.displayAndPrompt'],
  [false, false, 'effect.saved'],
] as const)('names what a Regex changes with display %s and prompt %s', (markdownOnly, promptOnly, key) => {
  expect(regexEffectLabel({ markdownOnly, promptOnly }, 'en')).toBe(translate(contentPresentationMessages, 'en', key));
});

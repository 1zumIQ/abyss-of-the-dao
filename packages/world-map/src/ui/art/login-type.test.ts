import { expect, it } from 'vitest';
import { messages } from '../messages';
import { SPOKEN } from '../render/login';
import { isDrawn, setLine } from './login-type';

it('has every letter of the English on the login, and leaves Chinese to the page', () => {
  const { touch, sight, hearing, taste, smell, language, destination } = messages.en;
  for (const text of ['✓', ...Object.values(SPOKEN).flat(), touch, sight, hearing, taste, smell, language]) expect(isDrawn(text), text).toBe(true);
  expect(isDrawn(destination)).toBe(false);
});

it('sets letters one after the other without any two of them touching', () => {
  const { letters, long } = setLine('Hearing', .32);
  expect(letters).toHaveLength(7);
  expect(letters.every(({ at }, index) => index === 0 || at > letters[index - 1].at + .1)).toBe(true);
  expect(long).toBeGreaterThan(letters[6].at);
});

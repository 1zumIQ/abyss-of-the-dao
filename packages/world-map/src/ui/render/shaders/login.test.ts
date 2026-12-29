import { expect, it } from 'vitest';
import { HUES, TONES } from './login';

const linear = (value: number) => (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
const brightness = ([red, green, blue]: readonly number[]) => .2126 * linear(red) + .7152 * linear(green) + .0722 * linear(blue);

// All of this keeps the login from flashing (WCAG 2.3.1), whatever turns, grows, passes or gives way in it.
it('gives the turning rings of a disc hues that are equally bright', () => {
  for (const [, middle, light, , violet, olive] of TONES) {
    const tones = [middle, light, violet, olive].map(brightness);
    expect(Math.max(...tones) - Math.min(...tones)).toBeLessThan(.1);
  }
});

it('has no saturated red among the bars', () => {
  for (const tone of HUES.flat()) {
    const [red, green, blue] = tone.map(linear);
    expect(red / (red + green + blue)).toBeLessThan(.8);
  }
});

it('keeps the silver bars, which come more often than the others allow, as bright as the void', () => {
  // The white of the void with its corners and pale strokes, as it measures in the film.
  const beyond = .8;
  for (const tone of HUES[5]) expect(Math.abs(brightness(tone) - beyond)).toBeLessThan(.1);
});

// @vitest-environment jsdom
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { resolveHostTheme } from './host-theme';

function themeOn(red: number, green: number, blue: number, alpha = 1): string {
  document.documentElement.removeAttribute('style');
  document.body.style.backgroundColor = `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  return resolveHostTheme(document);
}

describe('host theme from the rendered background', () => {
  afterEach(() => {
    document.body.removeAttribute('style');
    document.documentElement.removeAttribute('style');
  });

  it('for every gray level, switches from dark to light once as the background lightens', () => {
    const themes = Array.from({ length: 256 }, (_, level) => themeOn(level, level, level));
    const firstLight = themes.indexOf('light');

    expect(themes[0]).toBe('dark');
    expect(themes[255]).toBe('light');
    expect(themes.slice(firstLight).every((theme) => theme === 'light')).toBe(true);
  });

  it('never turns dark when one channel of an opaque background lightens', () => {
    const channel = fc.integer({ min: 0, max: 255 });
    fc.assert(
      fc.property(channel, channel, channel, fc.integer({ min: 0, max: 2 }), channel, (red, green, blue, index, lighter) => {
        const base: [number, number, number] = [red, green, blue];
        const raised: [number, number, number] = [...base];
        raised[index] = Math.max(base[index]!, lighter);
        if (themeOn(...base) === 'light') expect(themeOn(...raised)).toBe('light');
      }),
      { numRuns: 200, seed: 20261212 },
    );
  });

  it('reads the page background through a transparent body', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), (level) => {
        const opaque = themeOn(level, level, level);
        document.body.style.backgroundColor = 'rgba(255, 255, 255, 0)';
        document.documentElement.style.backgroundColor = `rgb(${level}, ${level}, ${level})`;
        expect(resolveHostTheme(document)).toBe(opaque);
      }),
      { numRuns: 100, seed: 20261213 },
    );
  });
});

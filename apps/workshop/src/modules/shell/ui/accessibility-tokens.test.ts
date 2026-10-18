import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const globals = readFileSync(
  fileURLToPath(new URL('../../../app/globals.css', import.meta.url)),
  'utf8',
);

function colorToken(name: string): string {
  const value = globals.match(
    new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'iu'),
  )?.[1];
  if (!value) throw new Error(`Missing solid color token --${name}`);
  return value;
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => (
    Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  ));
  const linear = channels.map((channel) => (
    channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * (linear[0] ?? 0)
    + 0.7152 * (linear[1] ?? 0)
    + 0.0722 * (linear[2] ?? 0);
}

function contrastRatio(foreground: string, background: string): number {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Workshop accessibility color tokens', () => {
  it('keeps faint text at 4.5:1 across every solid interactive surface', () => {
    const faint = colorToken('text-faint');
    for (const surface of [
      'bg',
      'panel',
      'panel-soft',
      'panel-raised',
      'panel-hover',
    ]) {
      expect(
        contrastRatio(faint, colorToken(surface)),
        `--text-faint on --${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

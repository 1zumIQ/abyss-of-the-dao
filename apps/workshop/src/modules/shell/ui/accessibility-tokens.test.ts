import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const globals = readFileSync(
  fileURLToPath(new URL('../../../app/globals.css', import.meta.url)),
  'utf8',
);

const sharedTokens = readFileSync(
  createRequire(import.meta.url).resolve('@daoyuan/ui/tokens.css'),
  'utf8',
);
const tokens = new Map<string, string>();
for (const source of [sharedTokens, globals]) {
  postcss.parse(source).walkRules(':root', (rule) => {
    rule.walkDecls(/^--/, ({ prop, value }) => { tokens.set(prop, value); });
  });
}

function colorToken(name: string): string {
  const value = tokens.get(name);
  if (!value) throw new Error(`Missing color token ${name}`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (alias) return colorToken(alias);
  if (!/^#[0-9a-f]{6}$/iu.test(value)) throw new Error(`Expected solid color token ${name}`);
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
    const faint = colorToken('--text-faint');
    for (const surface of [
      'bg',
      'panel',
      'panel-soft',
      'panel-raised',
      'panel-hover',
    ]) {
      expect(
        contrastRatio(faint, colorToken(`--${surface}`)),
        `--text-faint on --${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

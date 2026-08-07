// @vitest-environment node

import { readFileSync } from 'node:fs';
import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const stylesheet = postcss.parse(
  readFileSync(new URL('./fortune.css', import.meta.url), 'utf8'),
);

const tokens = postcss.parse(
  readFileSync(
    new URL('../../../../../../../packages/ui/src/styles/tokens.css', import.meta.url),
    'utf8',
  ),
);

const darkTokens = new Map(
  tokens.nodes
    .filter((node): node is Rule => node.type === 'rule' && node.selector === ':root')
    .flatMap((rule) => (
      rule.nodes.flatMap((node) => (
        node.type === 'decl' ? [[node.prop, node.value] as const] : []
      ))
    )),
);

function declarations(rule: Rule): ReadonlyMap<string, string> {
  return new Map(rule.nodes.flatMap((node) => (
    node.type === 'decl' ? [[node.prop, node.value] as const] : []
  )));
}

function color(rule: Rule, property: string): string {
  const value = declarations(rule).get(property);
  const resolved = value?.match(/^var\(--[\w-]+\)$/)
    ? darkTokens.get(value.slice(4, -1)) ?? ''
    : value ?? '';
  if (!/^#[0-9a-f]{6}$/iu.test(resolved)) {
    throw new Error(`${rule.selector} must declare ${property} as an opaque hex color`);
  }
  return resolved;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => (
    Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  )).map((channel) => (
    channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * (channels[0] ?? 0)
    + 0.7152 * (channels[1] ?? 0)
    + 0.0722 * (channels[2] ?? 0);
}

function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

describe('fortune category accessibility', () => {
  it('keeps every category label readable across idle, hover, and active states', () => {
    const base = stylesheet.nodes.find(
      (node): node is Rule => (
        node.type === 'rule' && node.selector === '.c-fortune-list__item'
      ),
    );
    if (base === undefined) throw new Error('Missing fortune list item styles');

    const backgrounds = [
      color(base, '--fortune-btn-bg'),
      color(base, '--fortune-btn-bg-hover'),
      color(base, '--fortune-btn-bg-active'),
    ];
    const categories = stylesheet.nodes.filter(
      (node): node is Rule => (
        node.type === 'rule'
        && node.selector.startsWith('.c-fortune-list__item--')
      ),
    );

    expect(categories.length).toBeGreaterThan(0);
    for (const category of categories) {
      const foregrounds = [
        color(category, '--fortune-btn-text'),
        color(category, '--fortune-btn-text-hover'),
        color(category, '--fortune-btn-text-active'),
      ];
      for (const [index, foreground] of foregrounds.entries()) {
        expect(
          contrastRatio(foreground, backgrounds[index] ?? ''),
          `${category.selector} state ${index}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

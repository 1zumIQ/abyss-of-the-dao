// @vitest-environment node

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./markdown.css', import.meta.url), 'utf8');

function readRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.match(new RegExp(`${escapedSelector}\\s*{([^}]*)}`, 'm'))?.[1] ?? '';
}

describe('markdown styles', () => {
  it('wraps code blocks inside mobile modal bounds', () => {
    const preRule = readRule('.c-markdown-body pre');
    expect(preRule).toContain('box-sizing: border-box;');
    expect(preRule).toContain('width: 100%;');
    expect(preRule).toContain('max-width: 100%;');
    expect(preRule).toContain('white-space: pre-wrap;');
    expect(preRule).toContain('overflow-wrap: anywhere;');
    expect(preRule).toContain('overflow-x: auto;');
    expect(preRule).not.toMatch(/\b\d*\.?\d+px\b/);

    const preCodeRule = readRule('.c-markdown-body pre code');
    expect(preCodeRule).toContain('background: none;');
    expect(preCodeRule).toContain('font: inherit;');

    const inlineCodeRule = readRule('.c-markdown-body code');
    expect(inlineCodeRule).toContain('overflow-wrap: anywhere;');
    expect(inlineCodeRule).toContain('max-width: 100%;');
    expect(inlineCodeRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });
});

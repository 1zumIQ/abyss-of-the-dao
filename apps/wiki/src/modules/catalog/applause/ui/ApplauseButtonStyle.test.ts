import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';

describe('ApplauseButton styles', () => {
  it('keeps the hold-progress ring inside the button border', () => {
    const path = resolve(process.cwd(), 'src/modules/catalog/applause/ui/applause.css');
    const stylesheet = postcss.parse(readFileSync(path, 'utf8'), { from: path });
    const rule = stylesheet.nodes.find(
      (node) => node.type === 'rule' && node.selector === '.c-applause-button::after',
    );
    const inset = rule?.type === 'rule'
      ? rule.nodes.find((node) => node.type === 'decl' && node.prop === 'inset')
      : undefined;

    expect(rule).toBeDefined();
    expect(inset?.type === 'decl' ? inset.value : undefined).toBe('0');
  });
});

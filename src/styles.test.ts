import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

function readRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.match(new RegExp(`${escapedSelector}\\s*{([^}]*)}`, 'm'))?.[1] ?? '';
}

describe('styles', () => {
  it('keeps the desktop filter wide enough for three realm columns', () => {
    expect(readRule('.content-layout')).toContain('grid-template-columns: 392px minmax(0, 1fr);');
  });

  it('lays out desktop realm options as three aligned columns', () => {
    expect(readRule('.filter-desktop .realm-options')).toContain('display: grid;');
    expect(readRule('.filter-desktop .realm-options')).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');
    expect(readRule('.filter-desktop .realm-options .filter-option')).toContain('width: 100%;');
  });
});

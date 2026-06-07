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

  it('keeps character card metadata aligned across variable descriptions', () => {
    expect(readRule('.card-body')).toContain('display: flex;');
    expect(readRule('.card-body')).toContain('flex-direction: column;');
    expect(readRule('.card-body')).toContain('height: 136px;');
    expect(readRule('.card-heading')).toContain('display: flex;');
    expect(readRule('.card-heading')).toContain('align-items: baseline;');
    expect(readRule('.card-body h2')).toContain('white-space: nowrap;');
    expect(readRule('.card-body h2')).toContain('text-overflow: ellipsis;');
    expect(readRule('.card-affiliation')).toContain('text-align: right;');
    expect(readRule('.card-affiliation')).toContain('white-space: nowrap;');
    expect(readRule('.card-body p')).toContain('height: 2.9em;');
    expect(readRule('.card-body p')).toContain('-webkit-line-clamp: 2;');
    expect(readRule('.badges')).toContain('margin-top: auto;');
  });
});

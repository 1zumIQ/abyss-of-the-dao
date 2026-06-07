import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

function readRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.match(new RegExp(`${escapedSelector}\\s*{([^}]*)}`, 'm'))?.[1] ?? '';
}

function readRuleAfter(marker: string, selector: string): string {
  const markerIndex = styles.indexOf(marker);
  expect(markerIndex).toBeGreaterThanOrEqual(0);
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.slice(markerIndex).match(new RegExp(`${escapedSelector}\\s*{([^}]*)}`, 'm'))?.[1] ?? '';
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

  it('decouples desktop modal media height from text content height', () => {
    expect(readRule('.character-modal')).toContain('--modal-desktop-height: min(calc(100vh - 48px), 760px);');
    expect(readRule('.character-modal')).toContain('height: var(--modal-desktop-height);');
    expect(readRule('.character-modal')).toContain('max-height: var(--modal-desktop-height);');
    expect(readRule('.modal-media')).toContain('calc(var(--modal-desktop-height) * var(--modal-media-aspect, 0.667))');

    const mobileMarker = '@media (max-width: 720px)';
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('height: auto;');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('max-height: calc(100vh - 48px);');
  });

  it('lets mobile modal media follow image height without blur fill', () => {
    const mobileMarker = '@media (max-width: 720px)';

    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('min-height: 0;');
    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('max-height: none;');
    expect(readRuleAfter(mobileMarker, '.modal-media .media-blur-bg')).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, '.modal-media img')).toContain('width: auto;');
    expect(readRuleAfter(mobileMarker, '.modal-media img')).toContain('height: auto;');
    expect(readRuleAfter(mobileMarker, '.modal-media img')).toContain('max-width: 100%;');
    expect(readRuleAfter(mobileMarker, '.modal-media img')).toContain('max-height: 48vh;');
  });
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

function rule(styles: string, selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`, 'u'))?.[1] ?? '';
}

describe('mobile shell responsive contracts', () => {
  const mobileShell = source('../../../../../../packages/ui/src/styles/mobile-shell.css');

  it('tightens only non-interactive spacing at 20rem while preserving the 22.5rem base layout', () => {
    const compactMarker = '@media (max-width: 20rem) {';
    const compactStart = mobileShell.indexOf(compactMarker);
    const compactEnd = mobileShell.indexOf(
      '/* ---- 底部分段控件标签栏',
      compactStart,
    );
    const compactStyles = mobileShell.slice(compactStart, compactEnd);
    const topbarStyles = mobileShell.slice(
      mobileShell.indexOf('/* ---- 顶栏 ---- */'),
      compactStart,
    );

    expect(compactStart).toBeGreaterThanOrEqual(0);
    expect(compactEnd).toBeGreaterThan(compactStart);
    expect(rule(topbarStyles, '.c-mobile-topbar')).toContain('gap: 0.5rem;');
    expect(rule(topbarStyles, '.c-mobile-topbar')).toContain(
      'padding: env(safe-area-inset-top, 0rem) 0.75rem 0;',
    );
    expect(compactStyles).toMatch(
      /\.c-mobile-topbar\s*\{[^}]*gap: 0\.25rem;[^}]*padding-inline: 0\.5rem;/u,
    );
    expect(compactStyles).toMatch(
      /\.c-mobile-topbar__actions,\s*\.c-mobile-topbar__leading-actions\s*\{[^}]*gap: 0\.25rem;/u,
    );
    expect(compactStyles).toMatch(
      /\.c-mobile-topbar__search-field\s*\{[^}]*gap: 0\.25rem;[^}]*padding-inline: 0\.5rem;/u,
    );
  });

  it('keeps every compact-shell interaction target at least 2.75rem', () => {
    expect(rule(mobileShell, '.c-mobile-topbar__action')).toMatch(
      /inline-size: 2\.75rem;[\s\S]*block-size: 2\.75rem;/u,
    );
    expect(rule(mobileShell, '.c-mobile-topbar__search-field')).toContain(
      'block-size: 2.75rem;',
    );
    expect(rule(mobileShell, '.c-mobile-topbar__search-input')).toMatch(
      /align-self: stretch;[\s\S]*min-block-size: 2\.75rem;[\s\S]*block-size: 100%;/u,
    );
    expect(rule(mobileShell, '.c-mobile-topbar__search-reset')).toMatch(
      /inline-size: 2\.75rem;[\s\S]*block-size: 2\.75rem;/u,
    );
    expect(rule(mobileShell, '.c-mobile-topbar__search-cancel')).toContain(
      'min-block-size: 2.75rem;',
    );
    expect(rule(mobileShell, '.c-mobile-tabbar__item')).toContain(
      'min-block-size: 3rem;',
    );
    expect(rule(mobileShell, '.c-mobile-menu__item')).toContain(
      'min-block-size: 2.75rem;',
    );
    expect(rule(mobileShell, '.c-mobile-menu__filter-reset')).toMatch(
      /inline-size: 2\.75rem;[\s\S]*block-size: 2\.75rem;/u,
    );
  });

  it('keeps all tab labels visible at both 20rem and 22.5rem', () => {
    expect(mobileShell).not.toContain('@container (max-inline-size: 21rem)');
    expect(rule(mobileShell, '.c-mobile-tabbar__item-label')).not.toMatch(
      /(?:clip|clip-path|position:\s*absolute|display:\s*none)/u,
    );
  });

  it('uses system colors and an explicit checked mark for forced-color switches', () => {
    const forcedColorsStart = mobileShell.indexOf('@media (forced-colors: active)');
    const reducedMotionStart = mobileShell.indexOf(
      '@media (prefers-reduced-motion: reduce)',
      forcedColorsStart,
    );
    const forcedColors = mobileShell.slice(forcedColorsStart, reducedMotionStart);

    expect(forcedColors).toMatch(
      /\.c-mobile-menu__switch\s*\{[^}]*background: Canvas;[^}]*border: 0\.125rem solid CanvasText;/u,
    );
    expect(forcedColors).toMatch(
      /\.c-mobile-menu__item\[data-state="checked"\] \.c-mobile-menu__switch\s*\{[^}]*background: Highlight;[^}]*border-color: Highlight;/u,
    );
    expect(forcedColors).toMatch(
      /\.c-mobile-menu__item\[data-state="checked"\] \.c-mobile-menu__switch::after\s*\{[^}]*color: Highlight;[^}]*content: "✓";[^}]*background: HighlightText;/u,
    );
  });
});

describe('Workshop reduced-motion contracts', () => {
  it('disables document smooth scrolling and skeleton animation', () => {
    const globals = source('../../../app/globals.css');
    const primitives = source('./primitives.css');

    expect(globals).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*html\s*\{[^}]*scroll-behavior: auto;/u,
    );
    expect(primitives).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.c-skeleton\s*\{[^}]*animation: none;/u,
    );
  });
});

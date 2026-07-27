import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readGlobalCssSource } from '#test/global-css';

const styles = readGlobalCssSource();
const postcssConfigPath = resolve(process.cwd(), 'postcss.config.mjs');
const sharedPostcssConfigPath = resolve(process.cwd(), '../../packages/config/postcss.mjs');
const globalCssEntrySource = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
const rootLayoutSource = readFileSync(resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');
const scrollbarStylesSource = readFileSync(
  resolve(process.cwd(), 'src/shared/styles/scrollbars.css'),
  'utf8',
);
const scrollbarCompatibilitySource = readFileSync(
  resolve(process.cwd(), 'src/app/composition/WikiScrollbarCompatibility.tsx'),
  'utf8',
);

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

function readRulesWithSelectorPrefix(selectorPrefix: string): string[] {
  const escapedPrefix = selectorPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...styles.matchAll(new RegExp(`[^{}]*${escapedPrefix}[^{}]*{([^}]*)}`, 'gm'))].map((match) => match[1]);
}

function findRuleIndices(selector: string): number[] {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...styles.matchAll(new RegExp(`${escapedSelector}\\s*{`, 'gm'))].map((match) => match.index ?? -1);
}

function readCssCustomProperty(rule: string, property: string): string {
  const escapedProperty = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return rule.match(new RegExp(`${escapedProperty}\\s*:\\s*([^;]+);`))?.[1].trim() ?? '';
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.trim().replace('#', '');
  expect(normalized).toHaveLength(6);
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ];
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hexToRgb(hex).map((channel) => {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('styles', () => {
  it('isolates Tailwind utility detection to explicit Wiki sources', () => {
    expect(globalCssEntrySource).toContain('@import "tailwindcss" source(none);');
    expect(styles).toContain('@source "../../";');
  });

  it('runs Tailwind through the Next PostCSS pipeline', () => {
    expect(existsSync(postcssConfigPath)).toBe(true);
    expect(readFileSync(postcssConfigPath, 'utf8')).toContain('@daoyuan/config/postcss');
    expect(readFileSync(sharedPostcssConfigPath, 'utf8')).toContain('@tailwindcss/postcss');
  });

  it('keeps the settings modal on solid project surfaces without glass effects', () => {
    const overlayRule = readRule('.c-dialog__overlay');
    const contentRule = readRule('.c-dialog__content');
    const buttonRule = readRule('.c-settings-account__action');

    expect(overlayRule).toContain('background: var(--modal-backdrop);');
    expect(overlayRule).not.toContain('backdrop-filter:');
    expect(contentRule).toContain('background: var(--panel);');
    expect(contentRule).not.toContain('gradient(');
    expect(buttonRule).not.toContain('filter: brightness');
    expect(readRule('.c-settings-account__action--primary'))
      .toContain('background: var(--gold);');
  });

  it('keeps applause embed auth surroundings transparent', () => {
    const applauseEmbedRule = styles.match(
      /html\[data-embed="applause"\],\s*html:has\(\.c-applause-embed\)\s*{([^}]*)}/m,
    )?.[1] ?? '';

    expect(applauseEmbedRule).toContain('--modal-backdrop: transparent;');
    expect(readRule('.c-dialog__overlay')).toContain('background: var(--modal-backdrop);');
  });

  it('keeps the desktop filter wide enough for three realm columns', () => {
    expect(readRule('.l-app-shell')).toContain('--desktop-filter-width: 24.5rem;');
    expect(readRule('.c-filter-panel')).toContain('width: var(--desktop-filter-width);');
  });

  it('pins the desktop filter while centering the gallery in the remaining desktop area', () => {
    expect(readRule('.l-app-shell')).toContain('--desktop-filter-rail: calc(var(--desktop-page-gutter) + var(--desktop-filter-width) + var(--desktop-filter-gap));');
    expect(readRule('.l-app-shell')).toContain('--desktop-safe-content-width: calc(100vw - var(--desktop-filter-rail) - var(--desktop-filter-rail));');
    expect(readRule('.l-app-shell')).toContain('--desktop-content-shift: calc((var(--desktop-filter-width) + var(--desktop-filter-gap)) / 2);');
    expect(readRule('.l-app-shell')).toContain('--desktop-shell-width: min(86.25rem, calc(100% - 2rem), max(52.5rem, var(--desktop-safe-content-width)));');
    expect(readRule('.l-app-shell')).toContain('width: var(--desktop-shell-width);');
    expect(readRule('.l-app-shell')).toContain('margin: 0 0 0 calc((100vw - var(--desktop-shell-width)) / 2 + var(--desktop-content-shift));');
    expect(readRule('.l-content-layout')).toContain('display: block;');
    expect(readRule('.c-filter-panel')).toContain('position: fixed;');
    expect(readRule('.c-filter-panel')).toContain('top: var(--desktop-page-gutter);');
    expect(readRule('.c-filter-panel')).toContain('bottom: var(--desktop-page-gutter);');
    expect(readRule('.c-filter-panel')).toContain('left: var(--desktop-page-gutter);');
    expect(readRule('.c-filter-panel')).toContain('overflow: hidden;');
    expect(readRule('.c-filter-panel')).toContain('box-shadow: 0 1.375rem 3.5rem rgba(0, 0, 0, 0.46), 0 0 0 0.0625rem rgba(228, 200, 120, 0.08);');
    expect(readRule('.c-filter-panel__desktop')).toContain('overflow-y: auto;');
    expect(readRule('.c-filter-panel__desktop')).toContain('overscroll-behavior: contain;');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.l-app-shell')).toContain('margin: 0 auto;');
    expect(readRuleAfter(mobileMarker, '.l-content-layout')).toContain('display: block;');
    expect(readRuleAfter(mobileMarker, '.c-filter-panel')).toContain('position: sticky;');
    expect(readRuleAfter(mobileMarker, '.c-filter-panel')).toContain('width: auto;');
    expect(readRuleAfter(mobileMarker, '.c-filter-panel')).toContain('overflow: hidden;');
  });

  it('keeps compact filter grids aligned and adapts them to wide sheets', () => {
    expect(readRule('.c-filter-group')).toContain('container: filter-group / inline-size;');
    expect(readRule('.c-filter-group__options')).toContain('display: grid;');
    expect(readRule('.c-filter-group__options')).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');
    expect(readRule('.c-filter-group__realm-options')).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');
    expect(readRule('.c-filter-group__options .c-filter-option')).toContain('width: 100%;');
    expect(readRule('.c-filter-panel__desktop .c-filter-group__realm-options .c-filter-option')).toContain('width: 100%;');
    expect(
      readRuleAfter(
        '@container filter-group (min-width: 40rem)',
        '.c-filter-group__options',
      ),
    ).toContain('grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));');
    expect(readRule('.c-filter-sheet')).toContain('width: min(100%, 75rem);');
    expect(readRule('.c-filter-sheet')).toContain('margin-inline: auto;');
  });

  it('keeps filter status compact and presents sorting as a flat connected control', () => {
    expect(readRule('.c-filter-panel')).toContain('grid-template-rows: auto minmax(0, 1fr);');
    expect(readRule('.c-filter-panel__toolbar')).toContain('align-self: start;');
    expect(readRule('.c-filter-panel__toolbar')).toContain('align-content: start;');
    expect(readRule('.c-filter-panel__toolbar-status')).toContain('display: flex;');
    expect(readRule('.c-filter-panel__toolbar-status')).toContain('align-items: center;');
    expect(readRule('.c-filter-panel__toolbar-status')).toContain('justify-content: space-between;');
    expect(styles).toContain('.c-filter-panel__scroll-top,\n.c-filter-panel__portrait-default,\n.c-filter-panel__favorites');
    expect(readRulesWithSelectorPrefix('.c-filter-panel__portrait-default').join('\n')).toContain('white-space: nowrap;');
    expect(readRulesWithSelectorPrefix('.c-filter-panel__portrait-default').join('\n')).toContain('min-height: 1.875rem;');
    expect(readRule('.c-filter-panel__favorites')).toContain('white-space: nowrap;');
    expect(readRule('.c-filter-panel__favorites')).toContain('min-height: 1.875rem;');
    expect(styles).toContain('.c-filter-panel__scroll-top svg,\n.c-filter-panel__favorites svg');
    expect(styles).toContain('.c-filter-panel__portrait-default:hover,\n.c-filter-panel__portrait-default:focus-visible,\n.c-filter-panel__favorites:hover,\n.c-filter-panel__favorites:focus-visible');
    expect(readRulesWithSelectorPrefix('.c-filter-panel__portrait-default:hover').join('\n'))
      .toContain('background: rgba(228, 200, 120, 0.1);');
    const sortControlRule = readRule('.c-filter-panel__sort-control');
    expect(sortControlRule).toContain('--sort-control-height: 1.75rem;');
    expect(sortControlRule).toContain('--sort-control-border-width: 0.0625rem;');
    expect(sortControlRule).toContain('--sort-control-indicator-height: 1.375rem;');
    expect(sortControlRule).toContain('--sort-control-indicator-width: max(');
    expect(sortControlRule).toContain('calc((100% / 3) - 0.375rem)');
    expect(sortControlRule).toContain('width: calc((var(--sort-control-height) * 3) - (var(--sort-control-border-width) * 4));');
    expect(sortControlRule).toContain('height: var(--sort-control-height);');
    expect(sortControlRule).toContain('padding: 0;');
    expect(sortControlRule).toContain('border-radius: calc(var(--sort-control-height) / 2);');
    expect(sortControlRule).toContain('background: var(--background);');
    expect(readRule('.c-filter-panel__sort-control::before')).toContain(
      'left: calc(var(--sort-control-indicator-center) - (var(--sort-control-indicator-width) / 2));',
    );
    expect(readRule('.c-filter-panel__sort-control::before')).toContain('width: var(--sort-control-indicator-width);');
    expect(readRule('.c-filter-panel__sort-control::before')).toContain('height: var(--sort-control-indicator-height);');
    expect(readRule('.c-filter-panel__sort-control::before')).toContain(
      'border-radius: calc(var(--sort-control-indicator-height) / 2);',
    );
    expect(readRule('.c-filter-panel__sort-control::before')).toContain('background: var(--gold-bright);');
    expect(readRule('.c-filter-panel__sort-control::before')).not.toContain('gradient(');
    expect(readRule('.c-filter-panel__sort-control::before')).toContain('left 280ms cubic-bezier(0.34, 1.24, 0.64, 1)');
    expect(readRule('.c-filter-panel__sort-control[data-sort-mode="discovery"]::before')).toContain('--sort-control-indicator-center: 50%;');
    expect(readRule('.c-filter-panel__sort-control[data-sort-mode="ranked"]::before')).toContain(
      '--sort-control-indicator-center: calc(100% * 5 / 6);',
    );
    expect(readRule('.c-filter-panel__sort-option')).toContain('flex: 1 1 0;');
    expect(readRule('.c-filter-panel__sort-option')).toContain('place-items: center;');
    expect(readRule('.c-filter-panel__sort-option[data-state="on"] svg')).toContain('transform: scale(1);');
    expect(readRule('.c-filter-panel__sort-option:active svg')).toContain('transform: scale(0.8);');
    expect(readRule('.c-filter-panel__sort-option[data-state="on"]')).toContain('color: #171a14;');
    expect(readRule('.c-filter-panel__sort-option.is-unavailable[data-state="on"]')).toContain('color: var(--text-muted);');
    const mobileSortControlRule = readRule(
      '.c-mobile-menu__custom .c-filter-panel__sort-control',
    );
    expect(mobileSortControlRule).toContain('--sort-control-height: 2.5rem;');
    expect(mobileSortControlRule).toContain('--sort-control-indicator-height: 2rem;');
    expect(mobileSortControlRule).toContain('calc((100% / 3) - 0.5rem)');
    expect(readRule('.c-filter-panel__search-reset-addon')).toContain('padding-right: 0.4375rem;');
    expect(readRule('.c-filter-panel__search-reset')).toContain('color: var(--text-muted);');
  });

  it('keeps mobile gallery quick actions compact and reuses shared filter actions', () => {
    const mobileMarker = '@media (max-width: 45rem)';
    const quickTogglesRule = readRuleAfter(mobileMarker, '.c-gallery-mobile-menu__quick-toggles');
    const filterActionsRule = readRule('.c-mobile-menu__filter-actions');
    const emptyResultsRule = readRuleAfter(mobileMarker, '.l-results-panel--empty');

    expect(quickTogglesRule).toContain('display: grid;');
    expect(quickTogglesRule).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');
    expect(filterActionsRule).toContain('display: grid;');
    expect(filterActionsRule).toContain('grid-template-columns: minmax(0, 1fr) auto;');
    expect(readRulesWithSelectorPrefix('.c-gallery-mobile-menu__quick-toggles [data-slot="button"]').join('\n'))
      .toContain('width: 100%;');
    expect(readRule('.c-mobile-menu__filter-trigger')).toContain('min-block-size: 2.75rem;');
    expect(readRule('.c-mobile-menu__filter-trigger')).toContain('border: 0;');
    expect(readRule('.c-mobile-menu__filter-reset')).toContain('inline-size: 2.75rem;');
    expect(emptyResultsRule).toContain('place-items: center;');
    expect(emptyResultsRule).toContain('100dvh');
    expect(readRule('.c-state-view--empty')).toContain('width: min(100%, 24rem);');
    expect(readRule('.c-catalog-results-state__icon')).toContain('border-radius: 50%;');
    expect(readRule('.c-filter-sheet__body')).toContain('flex: 1 1 auto;');
    expect(readRule('.c-filter-sheet__body')).toContain('min-block-size: 0;');
    expect(readRule('.c-filter-sheet__body')).toContain('-webkit-overflow-scrolling: touch;');
    expect(readRule('.c-filter-sheet__footer--gallery')).toContain('flex: 0 0 auto;');
  });

  it('shares Chrome-aligned scrollbar themes across desktop and mobile browsers', () => {
    expect(globalCssEntrySource).toContain(
      '@import "overlayscrollbars/styles/overlayscrollbars.css";',
    );
    expect(globalCssEntrySource).toContain('@import "../shared/styles/scrollbars.css";');
    expect(scrollbarStylesSource).toContain('--scrollbar-size: 0.5rem;');
    expect(scrollbarStylesSource).toContain('--scrollbar-track: transparent;');
    expect(scrollbarStylesSource).toContain('.os-theme-daoyuan');
    expect(scrollbarStylesSource).toContain('--os-size: var(--scrollbar-size);');
    expect(scrollbarStylesSource).toContain('--os-track-bg: var(--scrollbar-track);');
    expect(scrollbarStylesSource).toContain('--os-handle-bg: var(--scrollbar-thumb);');
    expect(scrollbarStylesSource).toContain('.c-scroll-region');
    expect(scrollbarStylesSource).toContain('@media (max-width: 48rem)');
    expect(scrollbarStylesSource).toContain('--scrollbar-size: 0.25rem;');
    expect(scrollbarStylesSource).toContain('--scrollbar-track: transparent;');
    expect(scrollbarStylesSource).toContain('--scrollbar-thumb: rgba(242, 234, 216, 0.34);');
    expect(scrollbarCompatibilitySource).toContain('scrollbarsOverlaid.y');
    expect(scrollbarCompatibilitySource).toContain('nativeScrollbarsOverlaid: true');
    expect(scrollbarCompatibilitySource).toContain('SCROLL_REGION_SELECTOR');
    expect(rootLayoutSource).toContain('<WikiScrollbarCompatibility />');
  });

  it('styles filter groups as collapsible accordion sections', () => {
    expect(readRule('.c-filter-group__head')).toContain('display: grid;');
    expect(readRule('.c-filter-group__head')).toContain('grid-template-columns: minmax(0, 1fr) auto auto;');
    expect(readRule('.c-filter-group__head')).toContain('overflow: hidden;');
    expect(readRule('.c-filter-group__accordion-trigger')).toContain('width: 100%;');
    expect(readRule('.c-filter-group__accordion-trigger')).toContain('justify-content: flex-start;');
    expect(readRule('.c-filter-group__actions')).toContain('justify-content: flex-start;');
    expect(readRule('.c-filter-group__accordion-toggle')).toContain('justify-self: end;');
    expect(readRule('.c-filter-group__accordion-toggle')).toContain('width: 1.5rem;');
    expect(readRule('.c-filter-group__actions [data-slot="button"]')).toContain('height: 1.5rem;');
    expect(readRule('.c-filter-group__actions [data-slot="button"]')).toContain('padding-inline: 0.3125rem;');
    expect(readRule('.c-filter-group__actions [data-slot="button"]')).toContain('font-size: 0.72rem;');
    expect(readRule('.c-filter-group__accordion-panel[hidden]')).toContain('display: none;');
  });

  it('uses the compact filter flow before narrow desktops crowd the fixed panel', () => {
    const compactMarker = '@media (max-width: 93.75rem)';

    expect(readRuleAfter(compactMarker, '.l-app-shell')).toContain('width: min(86.25rem, calc(100% - 2rem));');
    expect(readRuleAfter(compactMarker, '.l-app-shell')).toContain('margin: 0 auto;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel')).toContain('position: sticky;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel')).toContain('width: auto;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel')).toContain('overflow: hidden;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel')).toContain('0 0.25rem 0.75rem -0.75rem rgba(0, 0, 0, 0.62)');
    expect(readRuleAfter(compactMarker, '.c-filter-panel.is-pinned')).toContain('0 0.25rem 0.875rem -0.875rem rgba(0, 0, 0, 0.72)');
    expect(readRuleAfter(compactMarker, '.c-filter-panel__desktop')).toContain('display: none;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel__mobile-filter-trigger')).toContain('display: inline-flex;');
    expect(readRuleAfter(compactMarker, '.c-filter-panel__active-count')).toContain('display: none;');
  });

  it('keeps character card metadata aligned across variable descriptions', () => {
    expect(readRule('.c-character-card')).toContain('overflow: visible;');
    expect(readRule('.c-character-card__open-btn')).toContain('color: inherit;');
    expect(readRule('.c-character-card__open-btn')).toContain('text-decoration: none;');
    expect(readRule('.c-character-card__open-btn')).toContain('overflow: hidden;');
    expect(readRule('.c-character-card__open-btn')).toContain('border-radius: inherit;');
    expect(readRule('.c-character-card__body')).toContain('display: flex;');
    expect(readRule('.c-character-card__body')).toContain('flex-direction: column;');
    expect(readRule('.c-character-virtual-grid')).toContain('--character-card-body-height: 7.75rem;');
    expect(readRule('.c-character-card__body')).toContain('height: 7.75rem;');
    expect(readRule('.c-character-card__body')).toContain('gap: 0.375rem;');
    expect(readRule('.c-character-card__heading')).toContain('display: flex;');
    expect(readRule('.c-character-card__heading')).toContain('align-items: baseline;');
    expect(readRule('.c-character-card__body h2')).toContain('white-space: nowrap;');
    expect(readRule('.c-character-card__body h2')).toContain('text-overflow: ellipsis;');
    expect(readRule('.c-character-card__title-line')).toContain('flex: 1 1 0;');
    expect(readRule('.c-character-card__title-line')).toContain('min-width: 0;');
    expect(readRule('.c-character-card__affiliation')).toContain('flex: 0 1 auto;');
    expect(readRule('.c-character-card__affiliation')).toContain('max-width: 46%;');
    expect(readRule('.c-character-card__affiliation')).toContain('text-align: right;');
    expect(readRule('.c-character-card__affiliation')).toContain('white-space: nowrap;');
    expect(readRule('.c-character-card__body p')).toContain('height: 2.9em;');
    expect(readRule('.c-character-card__body p')).toContain('-webkit-line-clamp: 2;');
    expect(readRule('.c-character-card__badges')).toContain('margin-top: auto;');
    expect(readRule('.c-character-card__badges')).not.toContain('padding-right:');
    expect(readRule('.c-character-card__badges')).not.toContain('min-height:');
  });

  it('anchors the gallery favorite control as a responsive bookmark marker', () => {
    expect(readRule('.c-character-card__favorite')).toContain('position: absolute;');
    expect(readRule('.c-character-card__favorite')).toContain('top: -0.75rem;');
    expect(readRule('.c-character-card')).toContain('--character-card-action-inline-shift: -0.25rem;');
    expect(readRule('.c-character-card')).toContain(
      '--character-card-applause-inline-end: calc(0.5rem + var(--character-card-action-inline-shift));',
    );
    expect(readRule('.c-character-card')).toContain(
      '--character-card-favorite-inline-center: calc(1.4375rem + var(--character-card-action-inline-shift));',
    );
    expect(readRule('.c-character-card__favorite')).toContain(
      'right: var(--character-card-favorite-inline-center);',
    );
    expect(readRule('.c-character-card__favorite')).toContain('translate: 50% 0;');
    expect(readRule('.c-character-card__applause-pill')).toContain(
      'right: var(--character-card-applause-inline-end);',
    );
    expect(readRule('.c-character-card__applause-pill')).toContain('display: flex;');
    expect(readRule('.c-character-card__applause-pill')).toContain('align-items: center;');
    expect(readRule('.c-character-card__applause-pill')).toContain('overflow: visible;');
    expect(readRule('.c-character-card__applause-pill')).toContain('pointer-events: none;');
    expect(readRule('.c-character-card__applause-pill')).toContain('--character-card-applause-button-size: 1.625rem;');
    expect(readRule('.c-character-card__applause-pill')).toContain('--character-card-applause-icon-size: 0.9375rem;');
    expect(readRule('.c-character-card__applause-pill')).toContain('--character-card-rank-badge-size: 1.375rem;');
    expect(readRule('.c-character-card__applause-pill[data-has-rank="true"]')).toContain('border-radius: 62.4375rem;');
    expect(readRule('.c-character-card__applause-pill[data-has-rank="true"]')).toContain('background: rgba(8, 10, 7, 0.94);');
    expect(readRule('.c-character-card__applause-pill .c-character-action-button')).toContain('pointer-events: auto;');
    expect(readRule('.c-character-card__applause-pill .c-character-action-button > svg')).toContain(
      'width: var(--character-card-applause-icon-size);',
    );
    expect(readRule('.c-character-card__applause-pill .c-character-action-button > svg')).toContain(
      'height: var(--character-card-applause-icon-size);',
    );
    const pillButtonRule = readRule('.c-character-card__applause-pill[data-has-rank="true"] .c-character-action-button');
    expect(pillButtonRule).toContain('position: relative;');
    expect(pillButtonRule).not.toContain('border-left-color:');
    const pillDividerRule = readRule('.c-character-card__applause-pill[data-has-rank="true"] .c-character-action-button::before');
    expect(pillDividerRule).toContain('inset-block: 0.25rem;');
    expect(pillDividerRule).toContain('background: rgba(228, 200, 120, 0.32);');
    expect(readRule('.c-character-card__rank-trigger')).toContain(
      'block-size: var(--character-card-rank-badge-size);',
    );
    expect(readRule('.c-character-card__rank-trigger .c-applause-rank-badge')).toContain(
      '--rank-badge-size: var(--character-card-rank-badge-size);',
    );
    expect(readRule('.c-character-card__rank-trigger .c-applause-rank-badge[data-tier]')).toContain(
      '--rank-badge-image-scale: 100%;',
    );
    expect(readRule('.c-character-card__rank-trigger .c-applause-rank-badge__image')).toContain(
      'aspect-ratio: 1 / 1;',
    );
    const cardRankTriggerRule = readRule(
      '.c-character-card__applause-pill > .c-applause-stats-trigger.c-character-card__rank-trigger',
    );
    expect(cardRankTriggerRule).toContain('inline-size: var(--character-card-rank-badge-size);');
    expect(cardRankTriggerRule).toContain('block-size: var(--character-card-rank-badge-size);');
    expect(cardRankTriggerRule).toContain(
      'pointer-events: auto;',
    );
    expect(readRulesWithSelectorPrefix('.c-character-card__open-btn > img').join('\n')).toContain(
      'aspect-ratio: 2 / 3;',
    );
    expect(readRule('.c-character-card:hover .c-character-card__open-btn > img')).toContain('transform: scale(1.025);');
    const cardActionSkeletonRules = readRulesWithSelectorPrefix('.c-loading-skeleton--card-applause').join('\n');
    expect(cardActionSkeletonRules).toContain('width: var(--character-card-applause-button-size);');
    expect(cardActionSkeletonRules).toContain('height: var(--character-card-applause-button-size);');
    expect(readRule('.c-character-card__favorite')).toContain('bottom: auto;');
    expect(readRule('.c-favorite-button--bookmark')).toContain('--icon-button-size: 2.75rem;');
    expect(readRule('.c-favorite-button--bookmark')).toContain('--icon-button-icon-size: 0.9375rem;');
    expect(readRule('.c-favorite-button--bookmark')).toContain('height: var(--icon-button-size);');
    expect(readRule('.c-favorite-button--bookmark')).toContain('background: transparent;');
    expect(readRule('.c-favorite-button--bookmark')).toContain('drop-shadow(0 0.1875rem 0.1875rem rgba(5, 8, 4, 0.42))');
    expect(readRule('.c-favorite-button--bookmark')).toContain('drop-shadow(0 0.375rem 0.4375rem rgba(5, 8, 4, 0.24))');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('bottom: 0.5rem;');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('width: 1.375rem;');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('height: 1.75rem;');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('background: #10130d;');
    expect(readRule('.c-favorite-button--bookmark::before')).not.toContain('linear-gradient(');
    expect(readRule('.c-favorite-button--bookmark::before')).not.toContain('inset 0 0.0625rem 0');
    expect(readRule('.c-favorite-button--bookmark::before')).not.toContain('filter:');
    expect(readRule('.c-favorite-button--bookmark::before')).not.toContain('background 150ms ease');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('box-shadow 150ms ease');
    expect(readRule('.c-favorite-button--bookmark::before')).toContain('clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 83%, 0 100%);');
    expect(readRule('.c-favorite-button--bookmark::after')).toContain('background: rgba(200, 164, 90, 0.42);');
    expect(readRule('.c-favorite-button--bookmark::after')).toContain('clip-path: polygon(0 100%, 50% 83%, 100% 100%, 92% 100%, 50% 87%, 8% 100%);');
    expect(readRule('.c-favorite-button--bookmark svg')).toContain('bottom: 1.0625rem;');
    expect(readRule('.c-loading-skeleton--favorite-bookmark')).toContain('top: -0.25rem;');
    expect(readRule('.c-loading-skeleton--favorite-bookmark')).toContain('bottom: auto;');
    expect(readRule('.c-loading-skeleton--favorite-bookmark')).toContain('width: 1.375rem;');
    expect(readRule('.c-loading-skeleton--favorite-bookmark')).toContain('height: 1.75rem;');

    const bookmarkRules = readRulesWithSelectorPrefix('.c-favorite-button--bookmark').join('\n');
    expect(bookmarkRules).toContain('linear-gradient(180deg, #ead88d 0%, #dbc16d 64%, #cbaa50 100%)');
    expect(bookmarkRules).toContain('left: calc(50% + 0.0625rem);');
    expect(bookmarkRules).toContain('background: linear-gradient(180deg, #b49443 0%, #75581d 100%);');
    expect(bookmarkRules).toContain('fill: rgba(255, 248, 220, 0.1);');
    expect(bookmarkRules).toContain('stroke: currentColor;');
    expect(bookmarkRules).toContain('stroke-width: 1.625;');
    expect(bookmarkRules).not.toContain('color: #17180f;');
    expect(bookmarkRules).toContain('background: transparent;');
    expect(bookmarkRules).toContain('drop-shadow(0.0625rem 0.375rem 0.5rem rgba(5, 8, 4, 0.28))');
    expect(bookmarkRules).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('lays out the virtualized character grid with responsive units', () => {
    expect(readRule('.c-character-virtual-grid')).toContain('--character-grid-card-min: 11.125rem;');
    expect(readRule('.c-character-virtual-grid')).toContain('--character-grid-gap: 1rem;');
    expect(readRule('.c-character-virtual-grid')).toContain('--featured-frame-inset-block: 0.5rem;');
    expect(readRule('.c-character-virtual-grid')).toContain('--featured-row-padding-block-start: 1.125rem;');
    expect(readRule('.c-character-virtual-grid')).toContain('--featured-row-padding-block-end: 0.5rem;');
    expect(readRule('.c-character-virtual-grid')).toContain('position: relative;');
    expect(readRule('.c-character-virtual-grid__spacer')).toContain('position: relative;');
    expect(readRule('.c-character-virtual-grid__row')).toContain('position: absolute;');
    expect(readRule('.c-character-virtual-grid__row')).toContain('transform: translateY(var(--virtual-row-start));');
    expect(readRule('.c-character-virtual-grid--static')).toContain('display: grid;');
    expect(readRule('.c-character-virtual-grid__static-row')).toContain('position: relative;');
    expect(readRule('.c-character-virtual-grid__row-grid')).toContain('grid-template-columns: repeat(var(--virtual-grid-columns), minmax(0, 1fr));');
    expect(readRule('.c-character-virtual-grid__row-grid')).toContain('gap: var(--character-grid-gap);');
    expect(readRule('.c-character-virtual-grid__row-grid--featured::before')).toContain('border: 0.0625rem solid rgba(228, 200, 120, 0.46);');
    expect(readRule('.c-character-virtual-grid__row-grid--featured::before')).toContain('var(--featured-frame-inset-block)');
    expect(readRule('.c-character-virtual-grid__row-grid--featured::before')).toContain('calc(-1 * var(--featured-frame-outset-inline))');
    expect(readRule('.c-character-virtual-grid__row-grid--featured')).toContain('padding-block:');
    expect(readRule('.c-character-virtual-grid__row-grid--featured')).toContain('var(--featured-row-padding-block-start)');
    expect(readRule('.c-character-virtual-grid__row-grid--featured')).toContain('var(--featured-row-padding-block-end)');
    expect(readRule('.c-character-virtual-grid__featured-label')).toContain('background: transparent;');
    expect(readRule('.c-character-virtual-grid__featured-label')).toContain('top: var(--featured-frame-inset-block);');
    expect(readRule('.c-character-virtual-grid__featured-label')).toContain('transform: translateY(-50%);');
    expect(readRule('.c-character-virtual-grid__featured-label')).toContain('drop-shadow(0 0 0.0625rem var(--bg))');
    expect(readRule('.c-character-virtual-grid__row-grid--loading')).toContain('pointer-events: none;');
    expect(readRule('.c-character-virtual-grid__row-grid--unmeasured')).toContain('grid-template-columns: repeat(auto-fill, minmax(var(--character-grid-card-min), 1fr));');
    expect(readRule('.c-character-virtual-grid__row-grid--unmeasured')).toContain('grid-auto-flow: column;');
    expect(readRule('.c-character-virtual-grid__row-grid--unmeasured')).toContain('overflow: clip;');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-virtual-grid')).toContain('--character-grid-card-min: 9.0625rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-virtual-grid')).toContain('--character-grid-gap: 0.625rem;');

    const virtualRules = readRulesWithSelectorPrefix('.c-character-virtual-grid').join('\n');
    expect(virtualRules).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('styles fortune selection buttons as comfortable high-contrast controls', () => {
    const directoryRule = readRulesWithSelectorPrefix('.c-fortune-directory__link')
      .find((rule) => rule.includes('cursor: pointer;')) ?? '';
    expect(directoryRule).toContain('background: #12160f;');
    expect(directoryRule).not.toContain('gradient(');
    expect(readRule('.c-fortune-directory__link::before')).toBe('');

    expect(readRule('.c-fortune-virtual-grid')).toContain('--fortune-grid-row-height: 3rem;');
    expect(readRuleAfter('/* ---- Mobile (≤ 45rem) ---- */', '.c-fortune-virtual-grid'))
      .toContain('--fortune-grid-card-min: 6.5rem;');
    const baseRule = readRule('.c-fortune-list__item');
    expect(baseRule).toContain('--fortune-btn-bg: #141811;');
    expect(baseRule).toContain('--fortune-btn-bg-hover: #1b2118;');
    expect(baseRule).toContain('--fortune-btn-bg-active: #232a20;');
    expect(baseRule).toContain('min-height: var(--fortune-grid-row-height);');
    expect(baseRule).toContain('background: var(--fortune-btn-bg);');
    expect(baseRule).toContain('--fortune-btn-text: #e2d6c2;');
    expect(baseRule).toContain('--fortune-btn-text-hover: #eee2cc;');
    expect(baseRule).toContain('--fortune-btn-text-active: #f2deb4;');
    expect(baseRule).toContain('color: var(--fortune-btn-text, #e2d6c2);');
    expect(baseRule).toContain('font-family: var(--font-serif);');
    expect(baseRule).toContain('font-weight: 500;');
    expect(baseRule).toContain('text-shadow: 0 0.0625rem 0.0625rem rgba(4, 5, 3, 0.42);');
    expect(baseRule).toContain('transition: transform 160ms ease, border-color 160ms ease, background 160ms ease, color 160ms ease, box-shadow 160ms ease;');
    expect(baseRule).not.toContain('gradient(');
    expect(readRule('.c-fortune-list__item::before')).toBe('');
    expect(readRule('.c-fortune-list__item::after')).toBe('');
    expect(readRule('.c-fortune-list__item[aria-current="true"]')).toContain('background: var(--fortune-btn-bg-active);');
    expect(readRule('.c-fortune-list__item:active')).toContain('transform: translateY(0.0625rem) scale(0.992);');
    expect(readRuleAfter('/* ---- Fortune reduced motion ---- */', '.c-fortune-list__item')).toContain('transition: none;');

    const categoryTextColors = new Map([
      ['.c-fortune-list__item--true', ['#ddc876', '#e9d68f', '#f3dfa3']],
      ['.c-fortune-list__item--restricted', ['#d8c9ad', '#e4d5ba', '#ecddc6']],
      ['.c-fortune-list__item--female', ['#e6afa8', '#efbeb7', '#f6cbc5']],
      ['.c-fortune-list__item--neutral', ['#c8d9bb', '#d4e6c7', '#def0d1']],
      ['.c-fortune-list__item--male', ['#bed4ea', '#cce1f5', '#d9ebfb']],
      ['.c-fortune-list__item--heavy-female', ['#dca4af', '#e8b3be', '#f2c3cc']],
      ['.c-fortune-list__item--heavy', ['#d09aa1', '#ddaab1', '#e9bbc1']],
    ]);
    for (const [selector, [textColor, hoverColor, activeColor]] of categoryTextColors) {
      const categoryRule = readRule(selector);
      expect(readCssCustomProperty(categoryRule, '--fortune-btn-text')).toBe(textColor);
      expect(readCssCustomProperty(categoryRule, '--fortune-btn-text-hover')).toBe(hoverColor);
      expect(readCssCustomProperty(categoryRule, '--fortune-btn-text-active')).toBe(activeColor);
      expect(contrastRatio(textColor, '#141811')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(activeColor, '#232a20')).toBeGreaterThanOrEqual(4.5);
    }

    expect(readRulesWithSelectorPrefix('.c-fortune-list__item').join('\n')).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('migrates mobile catalog search and filters into the iOS shell chrome', () => {
    expect(readRule('.c-catalog-sticky-panel')).toContain('position: sticky;');
    expect(readRule('.c-catalog-sticky-panel')).toContain('bottom: var(--catalog-sticky-panel-offset, 0);');
    expect(readRule('.c-fortune-detail-panel')).toContain('--catalog-sticky-panel-offset: 0.75rem;');

    // 共享 mobile-shell 在移动断点启用(顶栏 + 底部分段标签栏)
    const shellMarker = '@media (max-width: 45rem) {\n  :root {';
    expect(readRuleAfter(shellMarker, '.c-mobile-tabbar')).toContain('display: flex;');

    // 顶栏磨砂由共享 mobile-shell 负责,应用层只启用断点与安排内容避让
    const sharedTopbarMarker = '/* ---- 顶栏 ---- */';
    expect(styles).toContain('--mobile-shell-topbar-size: 4rem;');
    expect(readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar')).toContain('isolation: isolate;');
    const topbarTitleRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar__title');
    expect(topbarTitleRule).toContain('font-family: var(--font-serif, inherit);');
    expect(topbarTitleRule).toContain('font-size: clamp(1.375rem, 6vw, 1.625rem);');
    const topbarBadgeRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar__action-badge');
    expect(topbarBadgeRule).toContain('color: var(--bg, #0d100c);');
    expect(topbarBadgeRule).toContain('background: var(--gold-bright, #e4c878);');
    const searchActionSlotRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar__search-action-slot');
    expect(searchActionSlotRule).toContain('flex: none;');
    expect(searchActionSlotRule).toContain('inline-size: 2.75rem;');
    const searchCancelRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar__search-cancel');
    expect(searchCancelRule).toContain('inline-size: 100%;');
    expect(searchCancelRule).toContain('min-inline-size: 0;');
    const topbarBackdropRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-topbar::before');
    expect(topbarBackdropRule).toContain('background: var(--mobile-shell-topbar-surface);');
    expect(topbarBackdropRule).toContain('backdrop-filter: var(--mobile-shell-topbar-blur);');
    const mobileMenuRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-menu');
    expect(mobileMenuRule).toContain('inline-size: 14rem;');
    expect(mobileMenuRule).toContain('padding: 0.25rem;');
    const submenuRule = readRuleAfter(sharedTopbarMarker, '.c-mobile-menu--sub');
    expect(submenuRule).toContain('inline-size: 6.5rem;');
    expect(submenuRule).toContain('z-index: calc(var(--mobile-shell-z, 40) + 11);');
    expect(topbarBackdropRule).toContain('mask-image: linear-gradient(');

    // 桌面 sticky 头与旧移动控件让位于新 chrome
    expect(readRuleAfter(shellMarker, '.c-header')).toContain('display: none;');
    expect(readRuleAfter(shellMarker, '.c-filter-panel')).toContain('display: none;');
    expect(readRuleAfter(shellMarker, '.c-page-header__version-control')).toContain('display: none;');
    expect(styles).not.toContain('.c-catalog-mobile-toolbar');
    expect(styles).not.toContain('.c-lore-page__mobile-controls');

    // 原卡片型内容页统一使用阅读留白,Gallery 保持自己的移动端布局
    const contentGutterMarker = '/* Gallery 有独立移动端布局;原卡片型内容页使用一致的阅读留白 */';
    const contentPageRule = readRuleAfter(contentGutterMarker, '.c-character-detail');
    expect(contentPageRule).toContain('width: min(100%, 36rem);');
    expect(contentPageRule).toContain('padding-inline: var(--wiki-mobile-content-gutter);');

    // 气运详情 sticky 面板避开底部标签栏
    const fortuneMobileMarker = '@media (max-width: 45rem) {\n  .c-fortune-page__shell {';
    const fortuneMobileRule = readRuleAfter(fortuneMobileMarker, '.c-fortune-detail-panel');
    expect(fortuneMobileRule).toContain('--catalog-sticky-panel-offset: calc(');
    expect(fortuneMobileRule).toContain('var(--mobile-shell-tabbar-size, 4.5rem)');
  });

  it('keeps gallery loading aligned with the real shell using responsive units', () => {
    expect(readRule('.c-gallery-loading')).toContain('min-height: 100dvh;');
    expect(readRule('.c-gallery-loading__page')).toContain('opacity: 0.42;');
    expect(readRule('.c-gallery-loading__stage')).toContain('position: fixed;');
    expect(readRule('.c-gallery-loading__stage')).toContain('place-items: center;');
    expect(readRule('.c-gallery-loading__focus')).toContain('justify-items: center;');
    expect(readRule('.c-gallery-loading__sigil-ring')).toContain('animation: c-gallery-loading-spin 1.8s linear infinite;');
    expect(readRule('.c-gallery-loading__sigil-core')).toContain('animation: c-gallery-loading-pulse 1.6s ease-in-out infinite;');
    expect(readRule('.c-loading-skeleton')).toContain('overflow: hidden;');
    expect(readRule('.c-gallery-loading .c-filter-panel')).toContain('pointer-events: none;');
    expect(readRule('.c-character-card__image-skeleton')).toContain('aspect-ratio: 2 / 3;');
    expect(readRule('.c-loading-skeleton--search')).toContain('height: 1rem;');
    expect(readRule('.c-loading-skeleton--filter-button')).toContain('height: 2rem;');

    const loadingRules = readRulesWithSelectorPrefix('.c-loading-skeleton').join('\n');
    expect(loadingRules).not.toMatch(/\b\d*\.?\d+px\b/);
    expect(readRulesWithSelectorPrefix('.c-gallery-loading').join('\n')).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('decouples desktop modal media height from text content height', () => {
    expect(readRule('.c-character-modal')).toContain('--modal-desktop-height: min(calc(100dvh - 3rem), 47.5rem);');
    expect(readRule('.c-character-modal')).toContain('height: var(--modal-desktop-height);');
    expect(readRule('.c-character-modal')).toContain('max-height: var(--modal-desktop-height);');
    expect(readRule('.c-character-modal')).toContain('calc(var(--modal-media-height) * var(--modal-media-aspect, 0.667))');
    expect(readRule('.c-character-modal__media')).toContain('flex: 0 1 var(--modal-media-width);');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('max-height: 94dvh;');
  });

  it('gives route modal dialogs a restrained single-layer focus treatment', () => {
    expect(readRule('.c-character-modal')).toContain('outline: none;');

    const focusRule = readRulesWithSelectorPrefix('.c-character-modal:focus').join('\n');
    expect(styles).toContain('.c-character-modal:focus,\n.c-character-modal:focus-visible');
    expect(focusRule).toContain('border-color: rgba(228, 200, 120, 0.52);');
    expect(focusRule).not.toContain('outline:');
    expect(focusRule).not.toContain('outline-offset:');
  });

  it('keeps modal route loading on the real modal frame', () => {
    const loadingModalRule = readRule('.c-character-modal--loading');
    const loadingMediaRule = readRule('.c-character-modal__media--loading');
    const openingPortraitRule = readRule('.c-character-modal__media--opening .c-loading-skeleton--modal-portrait');
    const loadingMarkdownRule = readRule('.c-character-modal__markdown-section--loading');

    expect(loadingModalRule).toContain('pointer-events: none;');
    expect(loadingModalRule).not.toContain('height: auto;');
    expect(loadingModalRule).not.toContain('width: min(38rem');
    expect(loadingMediaRule).toContain('background: var(--panel-soft);');
    expect(openingPortraitRule).toContain('background: transparent;');
    expect(openingPortraitRule).toContain('pointer-events: none;');
    expect(loadingMarkdownRule).toContain('display: grid;');
    expect(readRule('.c-loading-skeleton--info-label')).toContain('height: 0.9rem;');
    expect(readRule('.c-loading-skeleton--info-value')).toContain('height: 1.2rem;');
    expect(readRule('.c-loading-skeleton--info-value')).toContain('margin-top: 0.125rem;');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-info-grid--loading .c-loading-skeleton--info-label')).toContain('height: calc(0.72rem * 1.2);');
    expect(readRuleAfter(mobileMarker, '.c-info-grid--loading .c-loading-skeleton--info-value')).toContain('height: 0.96rem;');
    expect(readRuleAfter(mobileMarker, '.c-info-grid--loading .c-loading-skeleton--info-value')).toContain('margin-top: 0.0625rem;');
    expect(readRulesWithSelectorPrefix('.c-character-modal--loading').join('\n')).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('keeps shared character detail content from adding modal layout wrappers', () => {
    const contentRule = readRule('.c-character-detail-content');
    const actionsRule = readRule('.c-character-detail-content__actions');

    expect(contentRule).toContain('display: contents;');
    expect(actionsRule).toContain('gap: 0.5rem;');
    expect(actionsRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('keeps the domain migration code textarea constrained for long pasted codes', () => {
    const codeRule = readRule('.c-domain-migration-import__code');

    expect(codeRule).toContain('field-sizing: fixed;');
    expect(codeRule).toContain('width: 100%;');
    expect(codeRule).toContain('max-width: 100%;');
    expect(codeRule).toContain('min-width: 0;');
    expect(codeRule).toContain('box-sizing: border-box;');
    expect(codeRule).toContain('overflow-wrap: anywhere;');
    expect(codeRule).toContain('word-break: break-all;');
    expect(codeRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('makes the copied migration link visually distinct', () => {
    const linkRule = readRule('.c-domain-migration-banner__manual-link');

    expect(linkRule).toContain('display: inline-flex;');
    expect(linkRule).toContain('border: 0.0625rem solid rgba(228, 200, 120, 0.46);');
    expect(linkRule).toContain('background: rgba(228, 200, 120, 0.13);');
    expect(linkRule).toContain('color: var(--gold-bright);');
    expect(linkRule).toContain('text-decoration: none;');
    expect(linkRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('keeps portrait variant switch above image preview layers', () => {
    const switchRule = readRule('.c-portrait-switch');
    const modalMediaRule = readRule('.c-character-modal__media');
    const detailPortraitRule = readRule('.c-character-detail__portrait-frame');

    expect(switchRule).toContain('z-index: var(--z-modal-absolute);');
    expect(switchRule).toContain('border-radius: 999rem;');
    expect(switchRule).toContain('background: rgba(10, 12, 9, 0.68);');
    expect(switchRule).toContain('0 0.3125rem 1rem rgba(0, 0, 0, 0.32)');
    expect(switchRule).toContain('pointer-events: auto;');
    expect(readRule('.c-portrait-switch__button')).toContain('border-radius: 999rem;');
    expect(readRule('.c-portrait-switch__button')).toContain('transition: background 180ms cubic-bezier(0.2, 0, 0, 1), color 180ms cubic-bezier(0.2, 0, 0, 1), transform 180ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms cubic-bezier(0.2, 0, 0, 1);');
    expect(readRule('.c-portrait-switch__button[data-active="true"]')).toContain('background: linear-gradient(180deg, rgba(250, 239, 205, 0.94), rgba(218, 184, 104, 0.9));');
    expect(readRule('.c-character-detail__portrait-switch')).toContain('border-radius: 0.1875rem;');
    expect(readRule('.c-character-detail__portrait-switch')).toContain('background: rgba(8, 11, 7, 0.86);');
    expect(readRule('.c-character-detail__portrait-switch .c-portrait-switch__button')).toContain('border-radius: 0.125rem;');
    expect(readRule('.c-character-detail__portrait-switch .c-portrait-switch__button[data-active="true"]')).toContain('linear-gradient(180deg, #f6db8b, #caa24a)');
    expect(modalMediaRule).toContain('isolation: isolate;');
    expect(detailPortraitRule).toContain('isolation: isolate;');
    expect(switchRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('uses a short portrait-image crossfade separate from mobile anchor transitions', () => {
    const mobileMarker = '@media (max-width: 45rem)';
    const fallbackRule = readRule('.c-character-modal__portrait-fallback');
    const fallbackFadeRule = readRule('.c-character-modal__portrait-fallback.is-releasing');
    const thumbRule = readRule('.c-character-modal__media .c-character-modal__media-image--thumb');
    const largeRule = readRule('.c-character-modal__media .c-character-modal__media-image--large');
    const mobileMediaRule = readRuleAfter(mobileMarker, '.c-character-modal__media');
    const portraitSwitchMediaRule = readRuleAfter(mobileMarker, '.c-character-modal.is-portrait-switching:not(.is-collapsed) .c-character-modal__media');

    expect(fallbackRule).toContain('position: absolute;');
    expect(fallbackRule).toContain('transition: opacity 220ms ease;');
    expect(fallbackFadeRule).toContain('opacity: 0;');
    expect(thumbRule).toContain('transition: opacity 200ms ease;');
    expect(largeRule).toContain('transition: opacity 200ms ease;');
    expect(mobileMediaRule).toContain('height 0.78s cubic-bezier(0.16, 1, 0.3, 1)');
    expect(portraitSwitchMediaRule).toContain('height 300ms cubic-bezier(0.16, 1, 0.3, 1)');
    expect(portraitSwitchMediaRule).toContain('max-height 300ms cubic-bezier(0.16, 1, 0.3, 1)');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-expanding .c-character-modal__media')).toContain('height 0.84s cubic-bezier(0.22, 1, 0.36, 1)');
    expect(styles).toContain('@media (prefers-reduced-motion: reduce) {\n  .c-character-modal__portrait-fallback {\n    transition: none;\n  }');
    expect(fallbackRule).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('gives standalone character detail pages a responsive mobile-first shell', () => {
    const mobileMarker = '@media (max-width: 45rem)';
    const detailRules = readRulesWithSelectorPrefix('.c-character-detail').join('\n');

    expect(readRule('.c-character-detail')).toContain('--detail-page-max: 74rem;');
    expect(readRule('.c-character-detail')).toContain('min-height: 100dvh;');
    expect(readRule('.c-character-detail__shell')).toContain('grid-template-columns: minmax(18rem, 25rem) minmax(0, 1fr);');
    expect(readRule('.c-character-detail__portrait-panel')).toContain('position: sticky;');
    expect(readRule('.c-character-detail__portrait-panel')).toContain('top: 7rem;');
    expect(readRule('.c-character-detail__reader-panel')).toContain('min-height: min(46rem, calc(100dvh - 5rem));');
    expect(readRuleAfter(mobileMarker, '.c-character-detail')).toContain('padding: 0.875rem 0 2rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__shell')).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__portrait-panel')).toContain('position: relative;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__reader-panel')).toContain('min-height: auto;');
    expect(detailRules).not.toMatch(/\b\d*\.?\d+px\b/);
  });

  it('prevents modal scroll chaining into the page', () => {
    expect(readRule('.l-modal-backdrop')).toContain('overscroll-behavior: contain;');
    expect(readRule('.c-character-modal')).toContain('overscroll-behavior: contain;');
    expect(readRule('.c-character-modal__content')).toContain('overscroll-behavior: contain;');
    expect(readRule('.c-character-modal__content')).toContain('overflow-anchor: none;');
  });

  it('centers embed modals against the full iframe viewport', () => {
    const embedRootRules = readRulesWithSelectorPrefix('html[data-embed]').join('\n');

    expect(embedRootRules).toContain('scrollbar-gutter: auto;');
  });

  it('keeps character modal scrollbars visible without reserving inline space', () => {
    const modalContentRule = readRule('.c-character-modal__content');
    const webkitScrollbarRule = readRule('.c-character-modal__content::-webkit-scrollbar');
    const modalContentRules = readRulesWithSelectorPrefix('.c-character-modal__content').join('\n');

    expect(modalContentRule).toContain('scrollbar-gutter: auto;');
    expect(webkitScrollbarRule).toBe('');
    expect(modalContentRules).not.toContain('scrollbar-width: none;');
    expect(modalContentRules).not.toContain('display: none;');
  });

  it('styles modal version controls with responsive units', () => {
    expect(readRule('.c-character-modal')).toContain('--modal-header-track-height: var(--modal-header-control-size);');
    expect(readRule('.c-character-modal')).toContain('--modal-header-chip-height: 1.5rem;');
    expect(readRule('.c-character-modal')).toContain('--modal-header-controls-offset: calc(');
    expect(readRule('.c-character-modal')).toContain('--modal-header-controls-inline-offset: var(--modal-header-controls-offset);');
    expect(readRule('.c-character-modal__title-stack')).toContain('display: flex;');
    expect(readRule('.c-character-modal__title-stack')).toContain('align-items: center;');
    expect(readRule('.c-character-modal__title-stack')).toContain('min-height: var(--modal-header-track-height, 2.125rem);');
    expect(readRule('.c-character-modal__title-row')).toContain('display: flex;');
    expect(readRule('.c-character-modal__title-row')).toContain('align-items: center;');
    expect(readRule('.c-character-modal__title-row')).toContain('gap: var(--modal-header-inline-gap, 0.5rem);');
    expect(readRule('.c-character-modal__title-row')).toContain('min-height: var(--modal-header-track-height, 2.125rem);');
    expect(readRule('.c-character-modal__title-row h2')).toContain('text-overflow: ellipsis;');
    expect(readRule('.c-character-modal__title-row h2')).toContain('line-height: 1.15;');
    expect(readRule('.c-character-modal__header')).toContain('min-height: var(--modal-header-track-height, 2.125rem);');
    expect(readRule('.c-character-modal__header')).toContain('align-items: center;');
    expect(readRule('.c-character-modal__version-tag')).toContain('height: var(--modal-header-chip-height, 1.5rem);');
    expect(readRule('.c-character-modal__version-tag')).toContain('padding: 0 0.5rem;');
    expect(readRule('.c-character-modal__version-tag')).toContain('border-radius: 999rem;');
    expect(readRule('.c-character-modal__version-tag')).toContain('cursor: pointer;');
    expect(readRule('.c-character-modal__title-row .c-character-gender-symbol')).toContain('height: var(--modal-header-chip-height, 1.5rem);');
    expect(readRule('.c-character-modal__control-btn')).toContain('--icon-button-size: var(--modal-header-control-size, 2.125rem);');
    expect(readRule('.c-character-modal__control-btn')).toContain('--icon-button-icon-size: var(--modal-header-control-icon-size, 1.25rem);');
    expect(readRule('.c-character-action-button')).toContain('width: var(--icon-button-size);');
    expect(readRule('.c-character-action-button svg')).toContain('width: var(--icon-button-icon-size);');
    expect(readRule('.c-icon-button')).toContain('width: var(--icon-button-size);');
    expect(readRule('.c-icon-button svg')).toContain('width: var(--icon-button-icon-size);');
    expect(readRule('.c-icon-button.c-character-modal__control-btn')).toContain('width: var(--icon-button-size);');
    expect(readRule('.c-icon-button.c-character-modal__control-btn svg')).toContain('width: var(--icon-button-icon-size);');
    expect(readRule('.c-embed-modal__wiki-link')).not.toContain('--icon-button-icon-size: 1.125rem;');
    expect(readRule('.c-character-modal__header-actions .c-character-modal__close-btn')).toContain('position: relative;');
    expect(readRule('.c-character-modal__header-actions .c-character-modal__close-btn')).toContain('top: auto;');
    expect(readRule('.c-character-modal__header-actions .c-character-modal__close-btn')).toContain('right: auto;');
    expect(readRule('.c-character-modal__absolute-controls')).toContain('top: var(--modal-header-controls-offset, 1.125rem);');
    expect(readRule('.c-character-modal__absolute-controls')).toContain('right: var(--modal-header-controls-offset, 1.125rem);');
    expect(readRule('.c-character-modal__absolute-controls')).toContain('align-items: center;');
    expect(readRule('.c-character-modal__absolute-controls')).toContain('height: var(--modal-header-track-height, 2.125rem);');
    const modalApplausePillRule = readRule('.c-character-modal__media > .c-character-applause-pill--modal');
    expect(modalApplausePillRule).toContain('--character-card-applause-button-size: var(--modal-header-control-size, 2.125rem);');
    expect(modalApplausePillRule).toContain('--character-card-applause-icon-size: var(--modal-header-control-icon-size, 1.25rem);');
    expect(modalApplausePillRule).toContain('--character-card-rank-badge-size: calc(var(--character-card-applause-button-size) - 0.25rem);');
    expect(modalApplausePillRule).toContain('right: var(--modal-header-controls-offset, 1.125rem);');
    expect(modalApplausePillRule).toContain('bottom: var(--modal-header-controls-offset, 1.125rem);');
    expect(readRule('.c-character-modal__back-btn')).toContain('top: var(--modal-header-controls-offset, 1.125rem);');
    expect(readRule('.c-character-modal__back-btn')).toContain('left: var(--modal-header-controls-inline-offset);');
    expect(readRule('.c-character-modal__back-btn')).toContain('z-index: var(--z-modal-absolute);');
    expect(readRule('.c-character-modal__state')).toContain('min-height: 12rem;');
    expect(readRule('.c-character-modal__content')).toContain('position: relative;');
    expect(readRule('.c-character-modal__content')).toContain('padding: var(--modal-content-padding, 1.5rem);');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-modal__title-row')).toContain('gap: var(--modal-header-inline-gap);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header')).toContain('gap: var(--modal-header-inline-gap);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header')).toContain('min-height: var(--modal-header-track-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-action-gap: 0.375rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-action-size: 1.875rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-header-track-height: var(--modal-mobile-action-size);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-header-controls-inline-offset: var(--modal-mobile-content-padding-inline);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).not.toContain('--modal-mobile-action-count');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header')).toContain('position: sticky;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal:not(.c-character-modal--state) .c-character-modal__header')).toContain('padding-right: 0;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal[data-mobile-action-fallback="true"]:not(.c-character-modal--state) .c-character-modal__header')).toContain('flex-wrap: wrap;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal[data-mobile-action-fallback="true"] .c-character-modal__mobile-action-menu')).toContain('order: -1;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal[data-mobile-action-fallback="true"] .c-character-modal__mobile-action-menu')).toContain('width: 100%;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('white-space: nowrap;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__title-stack')).toContain('flex: 1 1 auto;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header-actions')).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('display: flex;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('position: static;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-content-gap: 0.75rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('flex: 0 0 auto;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('align-self: center;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('align-items: center;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('height: var(--modal-header-track-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('min-height: var(--modal-header-track-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('gap: var(--modal-mobile-action-gap);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu')).toContain('margin: 0;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__content')).toContain('gap: var(--modal-mobile-content-gap);');
    expect(styles).not.toContain('.c-character-modal.is-collapsed .c-character-modal__mobile-action-menu');
    expect(styles).not.toContain('--modal-mobile-action-inline-size');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-drawer')).toContain('position: relative;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-drawer')).toContain('height: var(--modal-mobile-action-size);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer')).toContain('top: calc(var(--modal-mobile-action-size) + var(--modal-mobile-action-gap));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer')).toContain('bottom: auto;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer')).toContain('z-index: var(--z-modal-drawer);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer')).toContain('gap: var(--modal-mobile-action-gap);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer')).toContain('transform: translateY(-0.5rem) scale(0.94);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__action-drawer[data-open="true"]')).toContain('transform: translateY(0) scale(1);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__control-btn')).toContain('--icon-button-size: var(--modal-mobile-action-size);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__control-btn')).toContain('--icon-button-icon-size: 1rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__absolute-controls')).toContain('top: var(--modal-header-controls-offset);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__absolute-controls')).toContain('right: var(--modal-header-controls-offset);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__back-btn')).toContain('top: var(--modal-header-controls-offset);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__back-btn')).toContain('left: var(--modal-header-controls-inline-offset);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__version-tag')).toContain('gap: 0.125rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__version-tag')).toContain('height: var(--modal-header-chip-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__version-tag')).toContain('padding: 0 0.25rem;');
    expect(readRule('.c-loading-skeleton--modal-title')).toContain('height: calc(var(--modal-header-title-size, 1.55rem) * 1.15);');
    expect(readRuleAfter(mobileMarker, '.c-loading-skeleton--modal-title')).not.toContain('height:');
  });

  it('keeps the mobile modal summary from stretching the header row', () => {
    const mobileMarker = '@media (max-width: 45rem)';
    const summaryRule = readRuleAfter(mobileMarker, '.c-character-modal__summary');
    const actionMenuRule = readRuleAfter(mobileMarker, '.c-character-modal__mobile-action-menu');

    expect(summaryRule).toContain('grid-auto-rows: max-content;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header')).toContain('min-height: var(--modal-header-track-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__header')).toContain('position: sticky;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__control-btn')).toContain('--icon-button-size: var(--modal-mobile-action-size);');
    expect(actionMenuRule).toContain('position: static;');
    expect(actionMenuRule).toContain('height: var(--modal-header-track-height);');
    expect(actionMenuRule).toContain('align-items: center;');
    expect(actionMenuRule).toContain('align-self: center;');
    expect(actionMenuRule).toContain('gap: var(--modal-mobile-action-gap);');
    expect(actionMenuRule).toContain('margin: 0;');
  });

  it('keeps standalone detail actions on the title row with matching circular controls', () => {
    const characterActionRule = readRule('.c-character-action-button');
    expect(characterActionRule).toContain('width: var(--icon-button-size);');
    expect(characterActionRule).toContain('height: var(--icon-button-size);');
    expect(characterActionRule).toContain('padding: 0;');
    expect(characterActionRule).toContain('border-radius: 62.4375rem;');
    expect(readRule('.c-applause-stats-trigger')).toContain('min-height: var(--icon-button-size);');
    expect(readRule('.c-applause-stats-trigger')).toContain('border: 0;');
    expect(readRule('.c-applause-stats-trigger')).toContain('background: transparent;');
    expect(readRule('.c-applause-stats-trigger')).toContain('box-shadow: none;');
    // Hover filter must not sit on the trigger itself — CSS filter clips scaled rank logos.
    expect(readRule('.c-applause-stats-trigger')).toContain('overflow: visible;');
    expect(readRule('.c-applause-stats-trigger:hover')).toBe('');
    expect(readRule('.c-applause-stats-trigger:hover .c-applause-rank-badge__image')).toContain(
      'brightness(1.08)',
    );
    expect(readRulesWithSelectorPrefix('.c-applause-rank-badge__image').join('\n')).toContain('drop-shadow(');
    expect(readRule('.c-character-detail__hero')).toContain('flex-wrap: nowrap;');
    expect(readRule('.c-character-detail__hero-actions')).toContain('flex: 0 0 auto;');
    expect(readRule('.c-character-detail__hero-actions')).toContain('flex-wrap: nowrap;');
    expect(readRule('.c-character-detail__hero-actions .c-applause-button')).toContain('--icon-button-size: 2.25rem;');
    expect(readRule('.c-character-detail__stats-trigger')).toContain('--icon-button-size: 2.25rem;');
    expect(readRule('.c-character-detail__stats-trigger')).toContain('background: transparent;');
    expect(readRule('.c-character-modal__control-btn.c-applause-stats-trigger')).toContain('box-shadow: none;');

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-detail__hero')).toContain('align-items: center;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__hero-actions .c-applause-button')).toContain('--icon-button-size: 1.875rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__stats-trigger')).toContain('--icon-button-size: 1.875rem;');
  });

  it('keeps applause and WIKI action borders neutral while preserving semantic icon colors', () => {
    expect(readRule('.c-character-action-button')).toContain('border: 0.0625rem solid var(--button-border);');
    expect(readRule('.c-icon-button')).toContain('border: 0.0625rem solid var(--button-border);');

    const applauseRules = readRulesWithSelectorPrefix('.c-applause-button').join('\n');
    expect(applauseRules).not.toContain('border-color:');
    expect(readRule('.c-applause-button svg')).toContain('color: rgba(208, 107, 97, 0.76);');
    expect(readRule('.c-character-detail__hero-actions .c-applause-button')).not.toContain('border-color:');

    const wikiRules = readRulesWithSelectorPrefix('.c-embed-modal__wiki-link').join('\n');
    expect(wikiRules).not.toContain('border-color:');
    expect(readRule('.c-embed-modal__wiki-link svg')).toContain('color: var(--gold-bright);');
    expect(readRule('.c-icon-button.c-embed-modal__wiki-link:focus-visible')).toContain('outline: 0.125rem solid var(--ring);');
  });

  it('keeps like feedback compact, non-interactive, animated, and reduced-motion safe', () => {
    const popoverRule = readRule('.c-applause-count-popover');
    expect(popoverRule).toContain('width: max-content;');
    expect(popoverRule).toContain('max-width: calc(100dvw - 1rem);');
    expect(popoverRule).toContain('pointer-events: none;');
    expect(popoverRule).toContain('overflow: visible;');
    expect(readRulesWithSelectorPrefix('.c-applause-count-popover__number').join('\n')).toContain('transition: inline-size 160ms');
    expect(readRulesWithSelectorPrefix('.c-applause-count-popover__heart').join('\n')).toContain('color: #dd6464;');
    const badgeRule = readRule('.c-applause-count-popover__badge');
    expect(badgeRule).toContain('width: 1.375rem;');
    expect(badgeRule).toContain('overflow: visible;');
    expect(readRule('.c-applause-count-popover__badge[data-pulse="true"]')).toContain(
      'animation: c-applause-count-badge-pulse',
    );
    // Scale pulse stays on the slot; filter/glint is on the image so rank scale overflow is not clipped.
    expect(readRule('.c-applause-count-popover__badge[data-pulse="true"]')).not.toMatch(
      /animation:[^;]*filter/,
    );
    expect(
      readRule(
        '.c-applause-count-popover__badge[data-pulse="true"][data-state="ranked"] .c-applause-rank-badge__image',
      ),
    ).toContain('animation: c-applause-count-badge-glint-ranked');
    expect(styles).toContain('@keyframes c-applause-count-glyph-in-up');
    expect(styles).toContain('@keyframes c-applause-count-glyph-in-down');
    expect(styles).toContain('@keyframes c-applause-count-heart-pulse');
    expect(styles).toContain('@keyframes c-applause-count-badge-pulse');
    expect(styles).toContain('@keyframes c-applause-count-badge-pulse-ranked');
    expect(styles).toContain('@keyframes c-applause-count-badge-glint-ranked');
    expect(styles).toContain('@keyframes c-applause-count-badge-glint-neutral');

    expect(styles).toMatch(/\.c-applause-count-popover__number\s*{\s*transition: none;/);
  });

  it('keeps heat stats compact with a reserved ranking logo column', () => {
    const rankImageRule = readRulesWithSelectorPrefix('.c-applause-rank-badge__image')
      .find((rule) => rule.includes('object-fit: contain;')) ?? '';
    expect(rankImageRule).toContain(
      'transform: translateY(var(--rank-badge-image-shift-y)) scale(var(--rank-badge-image-scale));',
    );
    expect(rankImageRule).toContain('transform-origin: center;');
    expect(readRulesWithSelectorPrefix('.c-applause-rank-badge').join('\n')).toContain(
      'overflow: visible;',
    );
    // Image-scale normalization must remain on the image transform (not removed for clip workarounds).
    expect(rankImageRule).toContain('scale(var(--rank-badge-image-scale))');

    const tierTransforms = [
      ['rank-1', '126%', '-6.7%'],
      ['rank-2', '115.7%', '-2%'],
      ['rank-3', '115.5%', '-1.8%'],
      ['rank-4', '115.2%', '-2.3%'],
      ['rank-5', '114.2%', '-1.1%'],
      ['rank-6', '112.1%', '-0.5%'],
      ['rank-7', '112.6%', '-0.9%'],
      ['rank-10', '112.9%', '-1.1%'],
      ['rank-100', '112.1%', '-0.5%'],
      ['rank-100-plus', '114.1%', '-1.8%'],
    ] as const;
    for (const [tier, scale, shiftY] of tierTransforms) {
      const tierRule = readRule(`.c-applause-rank-badge[data-tier="${tier}"]`);
      expect(tierRule).toContain(`--rank-badge-image-scale: ${scale};`);
      expect(tierRule).toContain(`--rank-badge-image-shift-y: ${shiftY};`);
    }

    const popoverRule = readRule('.c-applause-stats-popover');
    expect(popoverRule).toContain('width: min(calc(100dvw - 1.5rem), 13.75rem);');
    expect(popoverRule).toContain('padding: 0.5625rem 0.625rem 0.625rem;');

    const rowRule = readRule('.c-applause-stats-popover__row');
    expect(rowRule).toContain('grid-template-columns: 3.6875rem minmax(0, 1fr);');
    expect(rowRule).toContain('--stats-label-width: 2.25rem;');
    expect(rowRule).toContain('--stats-badge-slot: 1.125rem;');
    expect(rowRule).toContain('--stats-label-badge-gap: 0.3125rem;');
    expect(rowRule).toContain('min-height: 1.625rem;');
    expect(rowRule).not.toContain('border-top:');
    const labelCellRule = readRule('.c-applause-stats-popover__row dt');
    expect(labelCellRule).toContain('grid-template-columns: var(--stats-label-width) var(--stats-badge-slot);');
    expect(labelCellRule).toContain('column-gap: var(--stats-label-badge-gap);');
    expect(labelCellRule).toContain('line-height: 1;');

    const logoSlotRule = readRule('.c-applause-stats-popover__rank-logo-slot');
    expect(logoSlotRule).toContain('display: grid;');
    expect(logoSlotRule).toContain('place-items: center;');
    expect(logoSlotRule).toContain('inline-size: var(--stats-badge-slot);');
    expect(logoSlotRule).toContain('block-size: var(--stats-badge-slot);');
    expect(logoSlotRule).toContain('overflow: visible;');
    // Total row must share the same label→badge gap so the badge column stays aligned.
    const totalDtRule = readRule('.c-applause-stats-popover__row--total dt');
    expect(totalDtRule).toContain('column-gap: var(--stats-label-badge-gap);');
    expect(totalDtRule).toContain(
      'grid-template-columns: var(--stats-label-width) minmax(var(--stats-badge-slot), max-content);',
    );
    expect(readRule('.c-applause-stats-popover__row--total')).toContain('border-top: 0.0625rem solid');
    expect(readRule('.c-applause-stats-popover__row--total .c-applause-stats-popover__rank-logo-slot')).toContain(
      'align-items: center;',
    );

    const featuredRule = readRule('.c-applause-stats-popover__row--featured');
    expect(featuredRule).toContain('position: relative;');
    expect(featuredRule).toContain('margin-inline: -0.1875rem;');
    expect(featuredRule).toContain('border-radius: 0.375rem;');
    expect(featuredRule).toContain('background: rgba(228, 200, 120, 0.065);');
    expect(featuredRule).toContain('inset 0 0 0 0.0625rem rgba(228, 200, 120, 0.32)');

    const unavailableRule = readRule('.c-applause-stats-popover__row dd[data-state="unavailable"]');
    expect(unavailableRule).toContain('justify-self: end;');
    expect(unavailableRule).toContain('font-size: 0.6875rem;');
    expect(unavailableRule).toContain('white-space: nowrap;');
  });

  it('keeps the mobile summary window sized to five metadata cards', () => {
    const mobileMarker = '@media (max-width: 45rem)';

    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-summary-window-height: 13rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-content-padding-block: 0.75rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-content-padding-inline: 0.625rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__content')).toContain('padding: var(--modal-mobile-content-padding-block) var(--modal-mobile-content-padding-inline);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__content')).not.toContain('padding-bottom: 0.625rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__summary')).toContain('gap: 0.6875rem;');
    expect(readRuleAfter(mobileMarker, '.c-info-grid')).toContain('gap: 0.4375rem;');
    expect(readRuleAfter(mobileMarker, '.c-info-grid div')).toContain('min-height: 2.375rem;');
    expect(readRuleAfter(mobileMarker, '.c-info-grid div')).toContain('padding: 0.3125rem 0.5rem;');
  });

  it('keeps mobile modal width independent from the image ratio and animates both directions', () => {
    const mobileMarker = '@media (max-width: 45rem)';

    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-width-viewport: min(calc(100vw - 1.25rem), 21.75rem);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-height-budget-width: calc((94dvh - var(--modal-mobile-summary-window-height) - var(--modal-mobile-modal-border-width) - var(--modal-mobile-media-border-width)) * 0.667 + var(--modal-mobile-modal-border-width));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-width-max: min(var(--modal-mobile-width-viewport), var(--modal-mobile-height-budget-width));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-width: var(--modal-mobile-width-max);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-modal-border-width: 0.125rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-media-border-width: 0.0625rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-media-content-width: calc(var(--modal-mobile-width) - var(--modal-mobile-modal-border-width));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-media-height-cap: calc(94dvh - var(--modal-mobile-summary-window-height) - var(--modal-mobile-modal-border-width));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-expanded-media-height: min(calc(var(--modal-mobile-media-content-width) * var(--modal-image-height-ratio, 1.499) + var(--modal-mobile-media-border-width)), var(--modal-mobile-media-height-cap));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-collapsed-media-height: clamp(22dvh, 25dvh, 28dvh);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('--modal-mobile-summary-window-height: 13rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal')).toContain('width: var(--modal-mobile-width);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__media')).toContain('aspect-ratio: var(--modal-media-aspect, 0.667);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__media')).toContain('height: var(--modal-mobile-expanded-media-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__media')).toContain('width: 100%;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__media')).toContain('transition: height 0.78s cubic-bezier(0.16, 1, 0.3, 1)');
    expect(readRuleAfter(mobileMarker, '.c-character-modal:not(.is-collapsed) .c-character-modal__media')).toContain('aspect-ratio: var(--modal-image-aspect, var(--modal-media-aspect, 0.667));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-expanding')).toContain('height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-expanding')).not.toContain('max-height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-expanding .c-character-modal__media')).toContain('transition: height 0.84s cubic-bezier(0.22, 1, 0.36, 1)');
  });

  it('keeps the mobile alias toggle on the second-row trailing edge', () => {
    const collapsedRule = readRule(
      '.c-collapsible-text[data-overflowing="true"][data-expanded="false"]',
    );
    const trailingSlotRule = readRule(
      '.c-collapsible-text[data-overflowing="true"][data-expanded="false"]::before',
    );
    const toggleRule = readRule(
      '.c-collapsible-text[data-overflowing="true"][data-expanded="false"] .c-collapsible-text__toggle',
    );

    expect(collapsedRule).toContain('max-height: calc(var(--collapsible-text-line-height) * var(--collapsible-text-lines));');
    expect(collapsedRule).not.toContain('grid-template-columns:');
    expect(trailingSlotRule).toContain('float: right;');
    expect(trailingSlotRule).toContain('shape-outside: inset(var(--collapsible-text-line-height) 0 0);');
    expect(toggleRule).toContain('position: absolute;');
    expect(toggleRule).toContain('bottom: 0;');
    expect(toggleRule).toContain('width: var(--collapsible-text-toggle-width);');
    expect(readRule('.c-collapsible-text__toggle')).toContain('margin-left: 0;');
  });


  it('switches mobile modal between a full-image anchor and a compact scrolling detail anchor', () => {
    const mobileMarker = '@media (max-width: 45rem)';

    expect(readRule('.c-character-modal__mobile-scroll-arrow-container')).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, '.l-modal-backdrop')).toContain('flex-direction: column;');
    expect(readRuleAfter(mobileMarker, '.l-modal-backdrop')).toContain('justify-content: flex-start;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__media img')).toContain('object-fit: contain;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-collapsed .c-character-modal__media')).toContain('height: var(--modal-mobile-collapsed-media-height);');
    expect(readRuleAfter(mobileMarker, '.c-character-modal .c-character-modal__content')).toContain('overflow-y: auto;');
    expect(readRuleAfter(mobileMarker, '.c-character-modal.is-collapsed .c-character-modal__content')).toContain('padding-bottom: calc(var(--modal-summary-anchor, 13.75rem) + var(--modal-mobile-content-padding-block));');
    expect(readRuleAfter(mobileMarker, '.c-character-modal__mobile-scroll-arrow-container')).toContain('display: flex;');
  });

  it('keeps mobile route navigation overlay buttons hidden so swipe remains the mobile navigation affordance', () => {
    const mobileMarker = '/* Mobile viewports */';
    const selector = '.c-modal-wrapper__mobile-nav-overlay-btn';
    const mobileRuleIndex = styles.indexOf(selector, styles.indexOf(mobileMarker));
    const trailingSameSelectorRules = findRuleIndices(selector).filter((index) => index > mobileRuleIndex);

    expect(readRule(selector)).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, selector)).not.toContain('display: flex;');
    expect(readRuleAfter(mobileMarker, selector)).not.toMatch(/\b\d*\.?\d+px\b/);
    expect(trailingSameSelectorRules).toEqual([]);
  });

  it('uses responsive units for the character detail page', () => {
    expect(readRule('.c-character-detail')).toContain('--detail-gap: 1.25rem;');
    expect(readRule('.c-character-detail__shell')).toContain('grid-template-columns: minmax(18rem, 25rem) minmax(0, 1fr);');
    expect(readRule('.c-character-detail__shell')).toContain('gap: 1rem;');

    const standaloneMediaRule = readRule('.c-character-detail__portrait-frame');
    expect(standaloneMediaRule).toContain('aspect-ratio: var(--character-image-aspect, 2 / 3);');
    expect(standaloneMediaRule).not.toMatch(/\b\d*\.?\d+px\b/);

    const mobileMarker = '@media (max-width: 45rem)';
    expect(readRuleAfter(mobileMarker, '.c-character-detail')).toContain('--detail-gap: 0.875rem;');
    expect(readRuleAfter(mobileMarker, '.c-character-detail__shell')).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(readRulesWithSelectorPrefix('.c-character-detail').join('\n')).not.toContain('px');
  });

  it('defines scroll behavior and scroll padding offset for the HTML element matching sticky header heights', () => {
    expect(readRule('html')).toContain('scroll-padding-top: 5.75rem;');
    expect(readRule('html')).toContain('scroll-behavior: smooth;');
    expect(rootLayoutSource).toContain('data-scroll-behavior="smooth"');

    const mobileMarker = '@media (max-width: 48rem)';
    expect(readRuleAfter(mobileMarker, 'html')).toContain('scroll-padding-top: 5rem;');
  });

});

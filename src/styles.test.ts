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
    expect(readRule('.app-shell')).toContain('--desktop-filter-width: 392px;');
    expect(readRule('.filter-panel')).toContain('width: var(--desktop-filter-width);');
  });

  it('pins the desktop filter while centering the gallery in the remaining desktop area', () => {
    expect(readRule('.app-shell')).toContain('--desktop-filter-rail: calc(var(--desktop-page-gutter) + var(--desktop-filter-width) + var(--desktop-filter-gap));');
    expect(readRule('.app-shell')).toContain('--desktop-safe-content-width: calc(100vw - var(--desktop-filter-rail) - var(--desktop-filter-rail));');
    expect(readRule('.app-shell')).toContain('--desktop-content-shift: calc((var(--desktop-filter-width) + var(--desktop-filter-gap)) / 2);');
    expect(readRule('.app-shell')).toContain('--desktop-shell-width: min(1380px, calc(100% - 32px), max(840px, var(--desktop-safe-content-width)));');
    expect(readRule('.app-shell')).toContain('width: var(--desktop-shell-width);');
    expect(readRule('.app-shell')).toContain('margin: 0 0 0 calc((100vw - var(--desktop-shell-width)) / 2 + var(--desktop-content-shift));');
    expect(readRule('.content-layout')).toContain('display: block;');
    expect(readRule('.filter-panel')).toContain('position: fixed;');
    expect(readRule('.filter-panel')).toContain('top: var(--desktop-page-gutter);');
    expect(readRule('.filter-panel')).toContain('bottom: var(--desktop-page-gutter);');
    expect(readRule('.filter-panel')).toContain('left: var(--desktop-page-gutter);');
    expect(readRule('.filter-panel')).toContain('overflow-y: auto;');
    expect(readRule('.filter-panel')).toContain('box-shadow: 0 22px 56px rgba(0, 0, 0, 0.46), 0 0 0 1px rgba(228, 200, 120, 0.08);');

    const mobileMarker = '@media (max-width: 720px)';
    expect(readRuleAfter(mobileMarker, '.app-shell')).toContain('margin: 0 auto;');
    expect(readRuleAfter(mobileMarker, '.content-layout')).toContain('display: block;');
    expect(readRuleAfter(mobileMarker, '.filter-panel')).toContain('position: sticky;');
    expect(readRuleAfter(mobileMarker, '.filter-panel')).toContain('width: auto;');
    expect(readRuleAfter(mobileMarker, '.filter-panel')).toContain('overflow: hidden;');
  });

  it('lays out desktop realm options as three aligned columns', () => {
    expect(readRule('.filter-desktop .realm-options')).toContain('display: grid;');
    expect(readRule('.filter-desktop .realm-options')).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');
    expect(readRule('.filter-desktop .realm-options .filter-option')).toContain('width: 100%;');
  });

  it('keeps filter status, favorites, and reset on one compact row', () => {
    expect(readRule('.filter-panel')).toContain('grid-template-rows: auto minmax(0, 1fr);');
    expect(readRule('.filter-toolbar')).toContain('align-self: start;');
    expect(readRule('.filter-toolbar')).toContain('align-content: start;');
    expect(readRule('.filter-toolbar-status')).toContain('display: flex;');
    expect(readRule('.filter-toolbar-status')).toContain('align-items: center;');
    expect(readRule('.filter-toolbar-status')).toContain('justify-content: space-between;');
    expect(readRule('.toolbar-favorites')).toContain('white-space: nowrap;');
    expect(readRule('.toolbar-favorites')).toContain('min-height: 30px;');
  });

  it('styles filter groups as collapsible accordion sections', () => {
    expect(readRule('.filter-group-head')).toContain('display: grid;');
    expect(readRule('.filter-group-head')).toContain('grid-template-columns: minmax(0, 1fr) auto auto;');
    expect(readRule('.filter-group-head')).toContain('overflow: hidden;');
    expect(readRule('.filter-accordion-trigger')).toContain('width: 100%;');
    expect(readRule('.filter-accordion-trigger')).toContain('justify-content: flex-start;');
    expect(readRule('.filter-group-actions')).toContain('justify-content: flex-start;');
    expect(readRule('.filter-accordion-toggle')).toContain('justify-self: end;');
    expect(readRule('.filter-accordion-toggle')).toContain('width: 20px;');
    expect(readRule('.filter-group-actions [data-slot="button"]')).toContain('height: 20px;');
    expect(readRule('.filter-group-actions [data-slot="button"]')).toContain('padding-inline: 5px;');
    expect(readRule('.filter-group-actions [data-slot="button"]')).toContain('font-size: 0.66rem;');
    expect(readRule('.filter-accordion-panel[hidden]')).toContain('display: none;');
  });

  it('uses the compact filter flow before narrow desktops crowd the fixed panel', () => {
    const compactMarker = '@media (max-width: 1500px)';

    expect(readRuleAfter(compactMarker, '.app-shell')).toContain('width: min(1380px, calc(100% - 32px));');
    expect(readRuleAfter(compactMarker, '.app-shell')).toContain('margin: 0 auto;');
    expect(readRuleAfter(compactMarker, '.filter-panel')).toContain('position: sticky;');
    expect(readRuleAfter(compactMarker, '.filter-panel')).toContain('width: auto;');
    expect(readRuleAfter(compactMarker, '.filter-panel')).toContain('overflow: hidden;');
    expect(readRuleAfter(compactMarker, '.filter-desktop')).toContain('display: none;');
    expect(readRuleAfter(compactMarker, '.mobile-filter-trigger')).toContain('display: inline-flex;');
    expect(readRuleAfter(compactMarker, '.filter-toolbar-active-count')).toContain('display: none;');
  });

  it('keeps character card metadata aligned across variable descriptions', () => {
    expect(readRule('.card-body')).toContain('display: flex;');
    expect(readRule('.card-body')).toContain('flex-direction: column;');
    expect(readRule('.card-body')).toContain('height: 136px;');
    expect(readRule('.card-heading')).toContain('display: flex;');
    expect(readRule('.card-heading')).toContain('align-items: baseline;');
    expect(readRule('.card-body h2')).toContain('white-space: nowrap;');
    expect(readRule('.card-body h2')).toContain('text-overflow: ellipsis;');
    expect(readRule('.card-title-line')).toContain('flex: 1 1 0;');
    expect(readRule('.card-title-line')).toContain('min-width: 0;');
    expect(readRule('.card-affiliation')).toContain('flex: 0 1 auto;');
    expect(readRule('.card-affiliation')).toContain('max-width: 46%;');
    expect(readRule('.card-affiliation')).toContain('text-align: right;');
    expect(readRule('.card-affiliation')).toContain('white-space: nowrap;');
    expect(readRule('.card-body p')).toContain('height: 2.9em;');
    expect(readRule('.card-body p')).toContain('-webkit-line-clamp: 2;');
    expect(readRule('.badges')).toContain('margin-top: auto;');
  });

  it('decouples desktop modal media height from text content height', () => {
    expect(readRule('.character-modal')).toContain('--modal-desktop-height: min(calc(100dvh - 48px), 760px);');
    expect(readRule('.character-modal')).toContain('height: var(--modal-desktop-height);');
    expect(readRule('.character-modal')).toContain('max-height: var(--modal-desktop-height);');
    expect(readRule('.character-modal')).toContain('calc(var(--modal-media-height) * var(--modal-media-aspect, 0.667))');
    expect(readRule('.modal-media')).toContain('flex: 0 1 var(--modal-media-width);');

    const mobileMarker = '@media (max-width: 720px)';
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('max-height: min(94dvh, var(--modal-mobile-expanded-frame-height));');
  });

  it('prevents modal scroll chaining into the page', () => {
    expect(readRule('.modal-backdrop')).toContain('overscroll-behavior: contain;');
    expect(readRule('.character-modal')).toContain('overscroll-behavior: contain;');
    expect(readRule('.modal-content')).toContain('overscroll-behavior: contain;');
    expect(readRule('.modal-content')).toContain('overflow-anchor: none;');
  });

  it('styles modal version controls with responsive units', () => {
    expect(readRule('.modal-title-stack')).toContain('display: block;');
    expect(readRule('.modal-title-row')).toContain('display: flex;');
    expect(readRule('.modal-title-row')).toContain('gap: 0.625rem;');
    expect(readRule('.modal-title-row h2')).toContain('text-overflow: ellipsis;');
    expect(readRule('.modal-version-tag')).toContain('padding: 0.2rem 0.5rem;');
    expect(readRule('.modal-version-tag')).toContain('border-radius: 999rem;');
    expect(readRule('.modal-version-tag')).toContain('cursor: pointer;');
    expect(readRule('.modal-card-close')).toContain('position: absolute;');
    expect(readRule('.modal-card-close')).toContain('top: 0.75rem;');
    expect(readRule('.modal-card-close')).toContain('right: 0.75rem;');
    expect(readRule('.modal-state')).toContain('min-height: 12rem;');

    const mobileMarker = '@media (max-width: 720px)';
    expect(readRuleAfter(mobileMarker, '.modal-title-row')).toContain('gap: 0.5rem;');
    expect(readRuleAfter(mobileMarker, '.modal-header')).toContain('gap: 0.5rem;');
    expect(readRuleAfter(mobileMarker, '.modal-header-actions')).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, '.modal-mobile-action-menu')).toContain('display: flex;');
    expect(readRuleAfter(mobileMarker, '.modal-mobile-action-menu')).toContain('position: absolute;');
    expect(readRuleAfter(mobileMarker, '.modal-mobile-action-menu')).toContain('top: calc(var(--modal-mobile-expanded-media-height) + 1.5rem);');
    expect(readRuleAfter(mobileMarker, '.modal-mobile-action-menu')).toContain('right: 0.875rem;');
    expect(readRuleAfter(mobileMarker, '.modal-mobile-action-menu')).toContain('z-index: 14;');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-collapsed .modal-mobile-action-menu')).toContain('top: calc(var(--modal-mobile-collapsed-media-height) + 1.5rem);');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer')).toContain('bottom: calc(100% + 0.375rem);');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer')).toContain('z-index: 13;');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer')).toContain('transform: translateY(0.5rem) scale(0.94);');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer[data-open="true"]')).toContain('transform: translateY(0) scale(1);');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer .icon-button')).toContain('width: 1.875rem;');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer .favorite')).toContain('width: 1.875rem;');
    expect(readRuleAfter(mobileMarker, '.modal-action-drawer-trigger')).toContain('width: 1.875rem;');
    expect(readRuleAfter(mobileMarker, '.modal-version-tag')).toContain('gap: 0.125rem;');
    expect(readRuleAfter(mobileMarker, '.modal-version-tag')).toContain('height: 1.5rem;');
    expect(readRuleAfter(mobileMarker, '.modal-version-tag')).toContain('padding: 0.0625rem 0.25rem;');
  });

  it('keeps mobile modal width independent from the image ratio and animates both directions', () => {
    const mobileMarker = '@media (max-width: 720px)';

    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-width-viewport: min(calc(100vw - 1.25rem), 21.75rem);');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-height-budget-width: calc((94dvh - var(--modal-mobile-summary-window-height) - var(--modal-mobile-modal-border-width) - var(--modal-mobile-media-border-width)) * 0.667 + var(--modal-mobile-modal-border-width));');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-width-max: min(var(--modal-mobile-width-viewport), var(--modal-mobile-height-budget-width));');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-width: var(--modal-mobile-width-max);');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-modal-border-width: 0.125rem;');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-media-border-width: 0.0625rem;');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-media-content-width: calc(var(--modal-mobile-width) - var(--modal-mobile-modal-border-width));');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-expanded-media-height: calc(var(--modal-mobile-media-content-width) * var(--modal-image-height-ratio, 1.499) + var(--modal-mobile-media-border-width));');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-collapsed-media-height: clamp(22dvh, 25dvh, 28dvh);');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('--modal-mobile-summary-window-height: 16.75rem;');
    expect(readRuleAfter(mobileMarker, '.character-modal')).toContain('width: var(--modal-mobile-width);');
    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('aspect-ratio: var(--modal-media-aspect, 0.667);');
    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('height: var(--modal-mobile-expanded-media-height);');
    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('width: 100%;');
    expect(readRuleAfter(mobileMarker, '.modal-media')).toContain('transition: height 0.78s cubic-bezier(0.16, 1, 0.3, 1)');
    expect(readRuleAfter(mobileMarker, '.character-modal:not(.is-collapsed) .modal-media')).toContain('aspect-ratio: var(--modal-image-aspect, var(--modal-media-aspect, 0.667));');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-expanding')).toContain('height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-expanding')).not.toContain('max-height: var(--modal-mobile-expanded-frame-height);');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-expanding .modal-media')).toContain('transition: height 0.84s cubic-bezier(0.22, 1, 0.36, 1)');
  });

  it('caps the mobile alias card at two lines without forcing empty space', () => {
    const mobileMarker = '@media (max-width: 720px)';
    const aliasRule = readRuleAfter(mobileMarker, '.info-grid .info-grid-alias');

    expect(aliasRule).toContain('max-height: 4.5rem;');
    expect(aliasRule).toContain('overflow: hidden;');
    expect(aliasRule).not.toContain('min-height: 4.5rem;');
  });

  it('switches mobile modal between a full-image anchor and a compact scrolling detail anchor', () => {
    const mobileMarker = '@media (max-width: 720px)';

    expect(readRule('.mobile-scroll-arrow-container')).toContain('display: none;');
    expect(readRuleAfter(mobileMarker, '.modal-backdrop')).toContain('flex-direction: column;');
    expect(readRuleAfter(mobileMarker, '.modal-backdrop')).toContain('justify-content: center;');
    expect(readRuleAfter(mobileMarker, '.modal-media img')).toContain('object-fit: contain;');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-collapsed .modal-media')).toContain('height: var(--modal-mobile-collapsed-media-height);');
    expect(readRuleAfter(mobileMarker, '.character-modal .modal-content')).toContain('overflow-y: auto;');
    expect(readRuleAfter(mobileMarker, '.character-modal.is-collapsed .modal-content')).toContain('padding-bottom: calc(var(--modal-summary-anchor, 13.75rem) + 0.875rem);');
    expect(readRuleAfter(mobileMarker, '.mobile-scroll-arrow-container')).toContain('display: flex;');
  });
});

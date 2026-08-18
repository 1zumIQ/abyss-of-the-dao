/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';

import {
  decodeEditorNavigationSearchParams,
  emptyEditorNavigationState,
} from '@/modules/authoring/domain';

import {
  assetRegionIdForPointer,
  basicFieldIdForPointer,
  entryRegionIdForPointer,
  entryFieldIdForPointer,
  focusEditorElement,
  relationRegionIdForPointer,
  textOffsetAtPosition,
} from './navigation';

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const assetId = 'asset_019f7920-0000-7000-8000-000000000003';

describe('authoring editor navigation', () => {
  it('maps collection findings to their owning editor regions', () => {
    expect(relationRegionIdForPointer('/dependencies')).toBe('relation-list-dependencies');
    expect(relationRegionIdForPointer('/conflicts/target')).toBe('relation-list-conflicts');
    expect(entryRegionIdForPointer('/entries')).toBe('entry-browser');
    expect(entryRegionIdForPointer('/ordering/worldbookOrder')).toBe('entry-order-list');
    expect(assetRegionIdForPointer('/assets')).toBe('asset-library-title');
    expect(assetRegionIdForPointer('/ordering/styleOrder')).toBe('style-order-list');
  });

  it('strictly decodes stable selections, JSON pointer, and text position', () => {
    expect(decodeEditorNavigationSearchParams({
      entry: entryId,
      asset: assetId,
      style: 'assets/theme.css',
      focus: '/content/extensions/depth',
      line: '7',
      column: '4',
    })).toEqual({
      entryId,
      assetId,
      stylePath: 'assets/theme.css',
      relation: null,
      relationTargetId: null,
      focusPointer: '/content/extensions/depth',
      textPosition: { line: 7, column: 4 },
    });
  });

  it('decodes an exact relation target only when both locator parts are present', () => {
    expect(decodeEditorNavigationSearchParams({
      relation: 'dependency',
      target: 'mod:example/tools',
    })).toMatchObject({
      relation: 'dependency',
      relationTargetId: 'mod:example/tools',
    });
    expect(decodeEditorNavigationSearchParams({ relation: 'conflict' }))
      .toBe(emptyEditorNavigationState);
  });

  it.each([
    { entry: [entryId] },
    { entry: 'entry-invalid' },
    { line: '2' },
    { line: '0', column: '1' },
    { focus: '/bad~pointer' },
    { style: 'assets/theme.css', unexpected: 'value' },
  ])('fails closed for invalid search state: %p', (input) => {
    expect(decodeEditorNavigationSearchParams(input)).toBe(emptyEditorNavigationState);
  });

  it('maps package and nested entry pointers to concrete form controls', () => {
    expect(basicFieldIdForPointer('/displayName')).toBe('draft-display-name');
    expect(entryFieldIdForPointer({
      type: 'worldbook',
      content: {} as never,
    }, `entry-${entryId}`, '/content/worldbook/extensions/depth')).toBe(`entry-${entryId}-worldbook-depth`);
    expect(entryFieldIdForPointer({
      type: 'worldbook',
      content: {} as never,
    }, `entry-${entryId}`, '/content/worldbook/keys')).toBe(`entry-${entryId}-worldbook-keys`);
    expect(entryFieldIdForPointer({
      type: 'character',
      content: {} as never,
    }, `entry-${entryId}`, '/content/worldbook/comment')).toBe(`entry-${entryId}-worldbook-comment`);
    expect(entryFieldIdForPointer({
      type: 'worldbook',
      content: {} as never,
    }, `entry-${entryId}`, '/content/images/0/theme')).toBe(`entry-${entryId}-image-0-theme`);
  });

  it('converts one-based line and column into a clamped textarea offset', () => {
    expect(textOffsetAtPosition('alpha\nbeta\ngamma', { line: 2, column: 3 })).toBe(8);
    expect(textOffsetAtPosition('alpha\nbeta', { line: 9, column: 99 })).toBe(10);
  });

  it('opens every collapsed settings level before focusing a linked field', () => {
    document.body.innerHTML = `
      <details id="advanced">
        <details id="group">
          <input id="target-field" />
        </details>
      </details>
    `;
    const target = document.getElementById('target-field');
    if (!(target instanceof HTMLElement)) throw new TypeError('Expected target field');
    target.scrollIntoView = () => undefined;

    focusEditorElement('target-field');

    expect(document.getElementById('advanced')).toHaveAttribute('open');
    expect(document.getElementById('group')).toHaveAttribute('open');
    expect(target).toHaveFocus();
  });
});

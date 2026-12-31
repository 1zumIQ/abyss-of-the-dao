/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import {
  decodeEditorNavigationSearchParams,
  emptyEditorNavigationState,
} from '@daoyuan/editor/authoring/domain';

import {
  focusEditorElement,
  focusTextPosition,
  textOffsetAtPosition,
} from './navigation';

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const assetId = 'asset_019f7920-0000-7000-8000-000000000003';

afterEach(() => vi.restoreAllMocks());

describe('authoring editor navigation', () => {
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

  it('converts one-based line and column into a clamped textarea offset', () => {
    expect(textOffsetAtPosition('alpha\nbeta\ngamma', { line: 2, column: 3 })).toBe(8);
    expect(textOffsetAtPosition('alpha\nbeta', { line: 9, column: 99 })).toBe(10);
  });

  it('opens every collapsed settings level before focusing a linked field', () => {
    document.body.innerHTML = `
      <details id="advanced">
        <details id="group">
          <input id="target-field" aria-label="Target field" />
        </details>
      </details>
    `;
    const target = screen.getByLabelText('Target field');
    target.scrollIntoView = () => undefined;

    focusEditorElement('target-field');

    expect(target).toBeVisible();
    expect(target).toHaveFocus();
  });

  it.each([[false, 'smooth'], [true, 'auto']] as const)('scrolls to a linked field with reduced motion %s as %s', (reduced, behavior) => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: reduced && query === '(prefers-reduced-motion: reduce)',
    }) as MediaQueryList);
    document.body.innerHTML = '<textarea id="target-field" aria-label="Target field">alpha</textarea>';
    const target = screen.getByLabelText<HTMLTextAreaElement>('Target field');
    const scrolls: unknown[] = [];
    target.scrollIntoView = (options) => { scrolls.push(options); };

    focusEditorElement('target-field');
    focusTextPosition(target, { line: 1, column: 1 });

    expect(scrolls).toEqual([{ block: 'center', behavior }, { block: 'center', behavior }]);
  });
});

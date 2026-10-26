/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';

import {
  decodeEditorNavigationSearchParams,
  emptyEditorNavigationState,
} from '@daoyuan/editor/authoring/domain';

import {
  focusEditorElement,
  textOffsetAtPosition,
} from './navigation';

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const assetId = 'asset_019f7920-0000-7000-8000-000000000003';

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
});

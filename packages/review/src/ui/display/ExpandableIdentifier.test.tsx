/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

import { ExpandableIdentifier } from './ExpandableIdentifier';
import { messages } from './messages';

const expandName = translate(messages, 'en', 'reviewidentifier.expandFullIdentifier');
const collapseName = translate(messages, 'en', 'reviewidentifier.collapseFullIdentifier');

describe('ExpandableIdentifier', () => {
  let resize: (() => void) | undefined;

  beforeEach(() => {
    resize = undefined;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(240);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(function scrollWidth(this: HTMLElement) {
        if (this.textContent === 'near-boundary-value') return 239;
        if (this.textContent === 'one-pixel-overflow') return 241;
        return (this.textContent?.length ?? 0) * 8;
      });
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        resize = () => callback([], this);
      }

      observe(): void {
        resize?.();
      }

      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('exposes the full value as text and tooltip despite single-line clamping', () => {
    const value = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.zhijiang';
    render(<ExpandableIdentifier value={value} />);

    expect(screen.getByTitle(value)).toHaveTextContent(value);
  });

  it.each([
    { value: 'short-id', offered: false },
    { value: 'near-boundary-value', offered: false },
    { value: 'one-pixel-overflow', offered: true },
  ])('offers disclosure only when the identifier is truncated ($value)', ({ value, offered }) => {
    render(<ExpandableIdentifier value={value} />);
    act(() => resize?.());

    expect(screen.queryByRole('button', { name: expandName }) !== null).toBe(offered);
  });

  it('expands a truncated identifier and offers to collapse it again', () => {
    render(<ExpandableIdentifier value={`mod:${'a'.repeat(80)}`} />);
    act(() => resize?.());

    const toggle = screen.getByRole('button', { name: expandName });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName(collapseName);
  });
});

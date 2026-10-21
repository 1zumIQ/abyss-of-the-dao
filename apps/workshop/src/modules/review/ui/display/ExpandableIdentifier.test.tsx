/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExpandableIdentifier } from './ExpandableIdentifier';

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

  it('only offers disclosure when the identifier is visually truncated', () => {
    const { rerender } = render(<ExpandableIdentifier value="short-id" />);
    expect(screen.queryByRole('button', { name: "Expand full identifier" }))
      .not.toBeInTheDocument();

    rerender(<ExpandableIdentifier value="near-boundary-value" />);
    expect(screen.queryByRole('button', { name: "Expand full identifier" }))
      .not.toBeInTheDocument();

    rerender(<ExpandableIdentifier value="one-pixel-overflow" />);
    act(() => resize?.());
    expect(screen.getByRole('button', { name: "Expand full identifier" }))
      .toBeInTheDocument();

    rerender(<ExpandableIdentifier value={`mod:${'a'.repeat(80)}`} />);
    act(() => resize?.());

    const toggle = screen.getByRole('button', { name: "Expand full identifier" });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: "Collapse full identifier" }))
      .toBeInTheDocument();
  });
});

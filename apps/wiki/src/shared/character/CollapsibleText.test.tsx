import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CollapsibleText } from './CollapsibleText';

describe('CollapsibleText', () => {
  it('only renders the toggle when text exceeds the configured line count', () => {
    let measuredHeight = 32;
    const nativeGetComputedStyle = window.getComputedStyle.bind(window);
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockImplementation(function mockScrollHeight(this: HTMLElement) {
        return this.classList.contains('c-collapsible-text__measurement') ? measuredHeight : 0;
      });
    const getComputedStyle = vi.spyOn(window, 'getComputedStyle')
      .mockImplementation((element) => {
        const styles = nativeGetComputedStyle(element);
        return new Proxy(styles, {
          get(target, property) {
            if (property === 'fontSize' || property === 'lineHeight') return '16px';
            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      });

    try {
      render(<CollapsibleText text="一段会根据真实排版决定是否折叠的文本" collapsedLines={2} />);

      expect(screen.queryByRole('button', { name: "Expand" })).not.toBeInTheDocument();

      measuredHeight = 48;
      fireEvent(window, new Event('resize'));

      const expandButton = screen.getByRole('button', { name: "Expand" });
      expect(expandButton).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(expandButton);

      expect(screen.getByRole('button', { name: "Collapse" })).toHaveAttribute('aria-expanded', 'true');
    } finally {
      scrollHeight.mockRestore();
      getComputedStyle.mockRestore();
    }
  });
});

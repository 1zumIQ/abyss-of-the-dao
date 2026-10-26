/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LocatorLink } from './LocatorLink';

describe('LocatorLink', () => {
  it('opens relation targets in the workspace without losing their readable label', () => {
    const onRelationsNavigate = vi.fn();
    render(
      <LocatorLink
        locator={{
          area: 'relations',
          target: { kind: 'relation', relation: 'dependency', targetId: 'dlc:daoyuan.core' },
        }}
        onRelationsNavigate={onRelationsNavigate}
        prefix="Location"
      />,
    );

    const link = screen.getByRole('link', { name: /dlc:daoyuan.core/u });
    expect(link).toHaveAttribute(
      'href',
      '#review-relation-dependency-dlc:daoyuan.core',
    );
    fireEvent.click(link);
    expect(onRelationsNavigate).toHaveBeenCalledWith(
      'review-relation-dependency-dlc:daoyuan.core',
    );
  });

  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])('keeps modified content-link clicks native: %j', (modifiers) => {
    const onContentNavigate = vi.fn();
    render(
      <LocatorLink
        locator={{ area: 'readme', target: { kind: 'file', path: 'README.md' } }}
        onContentNavigate={onContentNavigate}
      />,
    );

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers });
    fireEvent(screen.getByRole('link', { name: 'README' }), event);
    expect(event.defaultPrevented).toBe(false);
    expect(onContentNavigate).not.toHaveBeenCalled();
  });
});

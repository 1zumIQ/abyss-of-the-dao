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
});

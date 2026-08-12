/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReviewPage } from './review-page';

vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a data-prefetch={String(prefetch)} {...props}>{children}</a>
  ),
}));

describe('ReviewPage navigation', () => {
  it('makes package governance discoverable from the reviewer workspace', () => {
    render(<ReviewPage lead="审核内容" title="审核队列" />);

    const navigation = screen.getByRole('navigation', {
      name: '审核工作台导航',
    });
    const reviewQueueLink = within(navigation).getByRole('link', {
      name: '审核队列',
    });
    const administrationLink = within(navigation).getByRole('link', {
      name: '内容管理',
    });

    expect(reviewQueueLink).toHaveAttribute('href', '/workshop/review');
    expect(reviewQueueLink).toHaveAttribute('data-prefetch', 'false');
    expect(administrationLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(administrationLink).toHaveAttribute('target', '_blank');
    expect(administrationLink).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReviewPage } from './review-page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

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
  it('makes the governance sections discoverable from the reviewer workspace', () => {
    render(<ReviewPage lead="审核内容" title="审核队列" />);

    const navigation = screen.getByRole('navigation', {
      name: '审核工作台导航',
    });
    const reviewQueueLink = within(navigation).getByRole('link', {
      name: '审核队列',
    });
    const contentLink = within(navigation).getByRole('link', {
      name: '内容管理',
    });
    const publisherLink = within(navigation).getByRole('link', {
      name: '发布者管理',
    });
    const cardManifestLink = within(navigation).getByRole('link', {
      name: '卡片清单',
    });

    expect(reviewQueueLink).toHaveAttribute('href', '/workshop/review');
    expect(reviewQueueLink).toHaveAttribute('data-prefetch', 'false');
    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(contentLink).toHaveAttribute('data-prefetch', 'false');
    expect(publisherLink).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(cardManifestLink).toHaveAttribute('href', '/workshop/admin/card-manifests');
    for (const link of [contentLink, publisherLink, cardManifestLink]) {
      expect(link).not.toHaveAttribute('target');
      expect(link).not.toHaveAttribute('rel');
    }
    expect(within(navigation).queryByRole('link', { name: '创作中心' }))
      .not.toBeInTheDocument();
  });
});

/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReviewPage } from './review-page';

const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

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
  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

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

  it('opens the governance tabs in a new window inside the Tavern embed', () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() },
    });
    render(<ReviewPage lead="审核内容" title="审核队列" />);

    const navigation = screen.getByRole('navigation', {
      name: '审核工作台导航',
    });
    for (const name of ['内容管理', '发布者管理', '卡片清单']) {
      const link = within(navigation).getByRole('link', { name: `${name}（在新窗口打开）` });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(within(navigation).getByRole('link', { name: '审核队列' }))
      .not.toHaveAttribute('target');
  });
});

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
    prefetch: _prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a {...props}>{children}</a>
  ),
}));

describe('ReviewPage navigation', () => {
  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  it('renders the shared management tabs with the review section current', () => {
    render(<ReviewPage lead="审核内容" title="Review queue" />);

    const navigation = screen.getByRole('navigation', {
      name: "Administration navigation",
    });
    const reviewLink = within(navigation).getByRole('link', {
      name: "Review desk",
    });
    const contentLink = within(navigation).getByRole('link', {
      name: "Content management",
    });
    const publisherLink = within(navigation).getByRole('link', {
      name: "Publisher management",
    });
    const cleanupLink = within(navigation).getByRole('link', {
      name: "Cleanup issues",
    });
    const cardManifestLink = within(navigation).getByRole('link', {
      name: "Card manifests",
    });

    expect(reviewLink).toHaveAttribute('href', '/workshop/review');
    expect(reviewLink).toHaveAttribute('aria-current', 'page');
    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(publisherLink).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(cleanupLink).toHaveAttribute('href', '/workshop/admin/cleanup');
    expect(cardManifestLink).toHaveAttribute('href', '/workshop/admin/card-manifests');
    for (const link of [contentLink, publisherLink, cleanupLink, cardManifestLink]) {
      expect(link).not.toHaveAttribute('target');
      expect(link).not.toHaveAttribute('rel');
    }
    expect(within(navigation).queryByRole('link', { name: "Creation center" }))
      .not.toBeInTheDocument();
  });

  it('opens the governance tabs in a new window inside the Tavern embed', () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() },
    });
    render(<ReviewPage lead="审核内容" title="Review queue" />);

    const navigation = screen.getByRole('navigation', {
      name: "Administration navigation",
    });
    for (const name of ['Content management', 'Publisher management', 'Cleanup issues', 'Card manifests']) {
      const link = within(navigation).getByRole('link', { name: `${name}(opens in a new window)` });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(within(navigation).getByRole('link', { name: "Review desk" }))
      .not.toHaveAttribute('target');
  });
});

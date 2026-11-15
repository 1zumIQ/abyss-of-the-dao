/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherListReadModelV1 } from '@daoyuan/workshop-governance/identity/domain';

import { PublisherList } from './publisher-list';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const search = { label: 'Search publishers', value: 'sn', onValueChange: vi.fn() };

const publishers: WorkshopPublisherListReadModelV1 = {
  items: [{
    publisherId,
    securityRevision: 4,
    username: 'snow',
    displayName: 'Snow',
    status: 'banned',
    roles: [],
    createdAt: '2026-07-18T00:00:00.000Z',
    updatedAt: '2026-07-20T01:00:00.000Z',
    lastSeenAt: '2026-07-20T01:00:00.000Z',
    packageCount: 3,
    publishedPackageCount: 2,
    releaseCount: 9,
  }],
  nextCursor: null,
};

describe('PublisherList', () => {
  it('shows each publisher as one table row that links to its detail', () => {
    render(<PublisherList publishers={publishers} query={{ role: 'all', search: '', status: 'all' }} search={search} />);

    expect(screen.getByRole('searchbox', { name: 'Search publishers' })).toHaveValue('sn');
    expect(screen.getByRole('status')).toHaveTextContent('1 shown');
    const [, row] = screen.getAllByRole('row');
    expect(row!.querySelector('.c-admin-ident__cover')).toHaveAttribute('data-shape', 'round');
    expect(within(row!).getByRole('link', { name: 'Snow' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${publisherId}`);
    expect(row).toHaveTextContent('@snow');
    expect(row).toHaveTextContent('No roles');
    expect(row).toHaveTextContent('Banned');
    expect(within(row!).getAllByRole('cell').slice(3, 6).map((cell) => cell.textContent)).toEqual(['3', '2', '9']);
    expect(row).not.toHaveTextContent(publisherId);
  });

  it('applies a filter by link, keeping the search and the other filter and starting from the first page', () => {
    const onSecondPage = { cursor: publisherId, role: 'moderator', search: 'snow', status: 'all' } as const;
    render(<PublisherList publishers={publishers} query={onSecondPage} search={search} />);

    const status = screen.getByRole('group', { name: 'Status' });
    expect(within(status).getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(within(status).getByRole('link', { name: 'Banned' }))
      .toHaveAttribute('href', '/workshop/admin/publishers?q=snow&status=banned&role=moderator');
    const role = screen.getByRole('group', { name: 'Role' });
    expect(within(role).getByRole('link', { name: 'Reviewer' })).toHaveAttribute('aria-current', 'page');
    expect(within(role).getByRole('link', { name: 'All' })).toHaveAttribute('href', '/workshop/admin/publishers?q=snow');
  });

  it('asks to change the search or filters when nothing matches', () => {
    render(<PublisherList publishers={{ items: [], nextCursor: null }} query={{ role: 'all', search: 'nobody', status: 'all' }} search={search} />);

    expect(screen.getByRole('status')).toHaveTextContent('0 shown');
    expect(screen.getByText('Change the search, account status or role.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear filters' }))
      .toHaveAttribute('href', '/workshop/admin/publishers');
  });
});

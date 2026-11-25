/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherListReadModelV1 } from '@daoyuan/workshop-governance/identity/domain';

import { messages } from './publisher-messages';
import { messages as sharedMessages } from './shared-messages';
import { PublisherList } from './publisher-list';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);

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

const firstPage = { role: 'all', search: '', status: 'all' } as const;
const publisherRow = () => screen.getAllByRole('row')[1]!;
const cell = (index: number) => within(publisherRow()).getAllByRole('cell')[index]!;

describe('PublisherList', () => {
  it('shows the search and how many publishers are shown', () => {
    render(<PublisherList publishers={publishers} query={firstPage} search={search} />);

    expect(screen.getByRole('searchbox', { name: 'Search publishers' })).toHaveValue('sn');
    expect(screen.getByRole('status')).toHaveTextContent(tShared('administrationlist.shown', { count: 1 }));
  });

  it('shows each publisher as one table row that links to its detail', () => {
    render(<PublisherList publishers={publishers} query={firstPage} search={search} />);

    expect(within(cell(0)).getByRole('link', { name: 'Snow' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${publisherId}`);
    expect(within(cell(0)).getByText('@snow')).toBeInTheDocument();
    expect(publisherRow()).not.toHaveTextContent(publisherId);
  });

  it('shows the roles, status and counts in their cells', () => {
    render(<PublisherList publishers={publishers} query={firstPage} search={search} />);

    expect(within(cell(1)).getByText(t('publisherlist.noRoles'))).toBeInTheDocument();
    expect(within(cell(2)).getByText(t('banned'))).toBeInTheDocument();
    expect([3, 4, 5].map((index) => cell(index).textContent)).toEqual(['3', '2', '9']);
  });

  it('applies a status filter by link, keeping the search and the role and starting from the first page', () => {
    const onSecondPage = { cursor: publisherId, role: 'moderator', search: 'snow', status: 'all' } as const;
    render(<PublisherList publishers={publishers} query={onSecondPage} search={search} />);

    const status = screen.getByRole('group', { name: t('publisherlist.status') });
    expect(within(status).getByRole('link', { name: t('publisherlist.all') })).toHaveAttribute('aria-current', 'page');
    expect(within(status).getByRole('link', { name: t('banned') }))
      .toHaveAttribute('href', '/workshop/admin/publishers?q=snow&status=banned&role=moderator');
  });

  it('applies a role filter by link, keeping the search and starting from the first page', () => {
    const onSecondPage = { cursor: publisherId, role: 'moderator', search: 'snow', status: 'all' } as const;
    render(<PublisherList publishers={publishers} query={onSecondPage} search={search} />);

    const role = screen.getByRole('group', { name: t('publisherlist.role') });
    expect(within(role).getByRole('link', { name: t('reviewer') })).toHaveAttribute('aria-current', 'page');
    expect(within(role).getByRole('link', { name: t('publisherlist.all') })).toHaveAttribute('href', '/workshop/admin/publishers?q=snow');
  });

  it('asks to change the search or filters when nothing matches', () => {
    render(<PublisherList publishers={{ items: [], nextCursor: null }} query={{ ...firstPage, search: 'nobody' }} search={search} />);

    expect(screen.getByRole('status')).toHaveTextContent(tShared('administrationlist.shown', { count: 0 }));
    expect(screen.getByText(t('publisherlist.changeTheSearchAccountStatusOrRole'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tShared('administrationlist.clearFilters') }))
      .toHaveAttribute('href', '/workshop/admin/publishers');
  });
});

/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { QueueData } from './QueueData';

const mocks = vi.hoisted(() => ({
  queue: { data: undefined as unknown, error: undefined as unknown, isLoading: false, mutate: vi.fn() },
  decisions: { data: undefined as unknown, error: undefined as unknown, isLoading: false, mutate: vi.fn() },
  operations: { data: undefined as unknown, error: undefined as unknown, isLoading: false, mutate: vi.fn() },
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    replace: _replace,
    scroll: _scroll,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null; replace?: boolean; scroll?: boolean }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  usePathname: () => '/workshop/review',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('./hooks', () => ({
  useReviewQueue: () => mocks.queue,
  useReviewDecisions: () => mocks.decisions,
  useReviewPublicationOperations: () => mocks.operations,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const waiting = {
  view: 'waiting',
  query: { schemaVersion: 1, data: { packageType: 'all', lane: 'all', cursor: null, limit: 30 } },
} as const;

beforeEach(() => {
  for (const state of [mocks.queue, mocks.decisions, mocks.operations]) {
    state.data = undefined;
    state.error = undefined;
    state.isLoading = false;
    state.mutate.mockReset();
  }
});

describe('Review desk', () => {
  it('opens on Waiting with its count and keeps the type filter across tabs', () => {
    mocks.queue.data = {
      allowedPackageTypes: ['mod'],
      lanes: { waiting: 7, overdue: 2, stale: 0, scripts: 1 },
      items: [],
      nextCursor: null,
    };

    render(<QueueData desk={{ ...waiting, query: { ...waiting.query, data: { ...waiting.query.data, packageType: 'mod' } } }} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Review desk' })).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Review desk' }));
    expect(tabs.getByRole('link', { name: /Waiting\s*7/u })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Publishing' }))
      .toHaveAttribute('href', '/workshop/review?view=publishing&packageType=mod');
    expect(tabs.getByRole('link', { name: /Decided/u }))
      .toHaveAttribute('href', '/workshop/review?view=decided&packageType=mod');
  });

  it('loads each tab in one status inside the desk frame, with the tabs kept', () => {
    mocks.queue.isLoading = true;
    const { rerender } = render(<QueueData desk={waiting} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Review desk' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Review desk' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Loading pending submissions…' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);

    mocks.operations.isLoading = true;
    rerender(<QueueData desk={{ view: 'publishing', packageType: 'all' }} />);
    expect(screen.getByRole('status', { name: 'Loading publication tasks…' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('counts failed publishing tasks on the Publishing tab from the other tabs', () => {
    mocks.queue.data = {
      allowedPackageTypes: ['mod'],
      lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 },
      items: [],
      nextCursor: null,
    };
    mocks.operations.data = {
      items: [
        { operation: { status: 'failed' } },
        { operation: { status: 'succeeded' } },
        { operation: { status: 'failed' } },
      ],
      nextCursor: null,
    };

    render(<QueueData desk={waiting} />);

    expect(within(screen.getByRole('navigation', { name: 'Review desk' }))
      .getByRole('link', { name: /Publishing\s*2 failed/u })).toBeInTheDocument();
  });

  it('leaves the failed count out when the publishing read fails', () => {
    mocks.queue.data = {
      allowedPackageTypes: ['mod'],
      lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 },
      items: [],
      nextCursor: null,
    };
    mocks.operations.error = new WorkshopDataError('http', 'Forbidden', 403, 'REVIEW_FORBIDDEN');

    render(<QueueData desk={waiting} />);

    expect(within(screen.getByRole('navigation', { name: 'Review desk' }))
      .getByRole('link', { name: 'Publishing' })).toBeInTheDocument();
  });

  it('keeps an access failure inside the desk frame', () => {
    mocks.queue.error = new WorkshopDataError('http', 'Forbidden', 403, 'REVIEW_FORBIDDEN');

    render(<QueueData desk={waiting} />);

    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Review desk' })).toBeInTheDocument();
    expect(within(screen.getByRole('alert')).getByRole('heading', {
      name: 'No review permission',
    })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Review desk' })).not.toBeInTheDocument();
  });

  it('lists recent decisions with their reviewer on the Decided tab', () => {
    mocks.decisions.data = {
      allowedPackageTypes: ['mod', 'dlc'],
      items: [{
        decisionId: '01890d57-02d8-7cc1-98a1-123456789a01',
        submissionId: '01890d57-02d8-7cc1-98a1-123456789a02',
        packageId: `mod:${publisherId}.snow`,
        packageType: 'mod',
        version: '1.3.0',
        displayName: '灵兽图鉴',
        publisher: { publisherId, displayName: '白泽', username: 'baize' },
        outcome: 'rejected',
        decidedAt: '2026-07-19T00:00:00.000Z',
        reviewer: { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' },
      }],
      nextCursor: null,
    };

    render(<QueueData desk={{
      view: 'decided',
      query: { schemaVersion: 1, data: { packageType: 'all', cursor: null, limit: 30 } },
    }} />);

    expect(within(screen.getByRole('navigation', { name: 'Review desk' }))
      .getByRole('link', { name: /Decided/u })).toHaveAttribute('aria-current', 'page');
    const row = screen.getByRole('row', { name: /灵兽图鉴/u });
    expect(within(row).getByText('Rejected')).toBeVisible();
    expect(within(row).getByText('墨轩')).toBeVisible();
    expect(within(row).getByText('@moxuan')).toBeVisible();
    expect(within(row).getByRole('link', { name: 'Open the decided review of 灵兽图鉴 v1.3.0' }))
      .toHaveAttribute('href', '/workshop/review/submissions/01890d57-02d8-7cc1-98a1-123456789a02');
    expect(within(screen.getByRole('group', { name: 'Type' }))
      .getByRole('link', { name: 'DLC' })).toHaveAttribute('href', '/workshop/review?view=decided&packageType=dlc');
  });
});

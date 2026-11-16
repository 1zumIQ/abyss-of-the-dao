/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ListReviewQueueQueryV1,
  ReviewQueueRowTransportV1,
  ReviewQueueTransportV1,
} from '@daoyuan/review/domain';

import { ReviewQueue } from './review-queue';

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

const ids = Object.freeze({
  older: '01890d57-02d8-7cc1-98a1-123456789a01',
  newer: '01890d57-02d8-7cc1-98a1-123456789a02',
});
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const now = new Date('2026-07-22T00:00:00.000Z');

function row(overrides: Partial<ReviewQueueRowTransportV1> & {
  submissionId: string;
  submittedAt: string;
}): ReviewQueueRowTransportV1 {
  const { submissionId, submittedAt, ...rest } = overrides;
  return {
    submission: {
      submissionId,
      packageId: `mod:${publisherId}.snow`,
      version: '1.0.0',
      packageType: 'mod',
      displayName: '雷劫重制',
      owner: { kind: 'community', publisherId },
      submittedAt,
    },
    publisher: { publisherId, displayName: '雷霆工作室', username: 'thunder' },
    baseVersion: null,
    checks: { warningCount: 0, infoCount: 0, staleReasons: [] },
    contents: { imageCount: 0, scriptCount: 0, regexCount: 0 },
    reviewers: [],
    ...rest,
  };
}

function queue(
  allowedPackageTypes: ReviewQueueTransportV1['allowedPackageTypes'],
  items: ReviewQueueTransportV1['items'] = [row({ submissionId: ids.older, submittedAt: '2026-07-19T00:00:00.000Z' })],
): ReviewQueueTransportV1 {
  return {
    allowedPackageTypes,
    lanes: { waiting: items.length, overdue: 1, stale: 0, scripts: 1 },
    items,
    nextCursor: null,
  };
}

function query(data: Partial<ListReviewQueueQueryV1['data']> = {}): ListReviewQueueQueryV1 {
  return { schemaVersion: 1, data: { packageType: 'all', lane: 'all', cursor: null, limit: 30, ...data } };
}

describe('ReviewQueue capability filters', () => {
  it.each([
    [['mod'], false],
    [['mod', 'dlc'], true],
  ] as const)('projects allowed package filters for %j', (allowedTypes, hasDlc) => {
    render(<ReviewQueue now={now} query={query()} queue={queue([...allowedTypes])} />);

    const filters = within(screen.getByRole('group', { name: 'Type' }));
    expect(filters.getByRole('link', { name: 'Mod' }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod');
    expect(filters.queryByRole('link', { name: "DLC" }) !== null).toBe(hasDlc);
    if (hasDlc) expect(filters.getByRole('link', { name: "DLC" }))
      .toHaveAttribute('href', '/workshop/review?packageType=dlc');
  });
});

describe('ReviewQueue triage and rows', () => {
  it('counts each lane and links it as a filter of the current type', () => {
    render(<ReviewQueue now={now} query={query({ packageType: 'mod', lane: 'overdue' })} queue={queue(['mod'])} />);

    const triage = within(screen.getByRole('group', { name: 'Triage' }));
    const overdue = triage.getByRole('link', { name: /Over 48 hours/u });
    expect(overdue).toHaveAttribute('aria-current', 'true');
    expect(overdue).toHaveTextContent('1');
    expect(triage.getByRole('link', { name: /With scripts/u }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod&lane=scripts');
    expect(triage.getByRole('link', { name: /Waiting/u }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod');
  });

  it('shows the work, whether it is new or an update, its checks, contents and wait', () => {
    render(<ReviewQueue
      now={now}
      query={query()}
      queue={queue(['mod'], [
        row({
          submissionId: ids.older,
          submittedAt: '2026-07-19T00:00:00.000Z',
          baseVersion: '2.4.1',
          checks: { warningCount: 2, infoCount: 1, staleReasons: ['catalog_changed'] },
          contents: { imageCount: 6, scriptCount: 1, regexCount: 0 },
        }),
        row({ submissionId: ids.newer, submittedAt: '2026-07-21T21:00:00.000Z' }),
      ])}
    />);

    const table = screen.getByRole('table');
    const [older, newer] = within(table).getAllByRole('row').slice(1);
    expect(within(older!).getByRole('link', { name: '雷劫重制' }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
    expect(within(older!).getByText(/^by 雷霆工作室/u)).toBeVisible();
    expect(within(older!).queryByText(`mod:${publisherId}.snow`)).not.toBeInTheDocument();
    expect(within(older!).getByText('Update from 2.4.1')).toBeVisible();
    expect(within(older!).getByText('2 warnings')).toBeVisible();
    expect(within(older!).getByText('Dependencies changed')).toBeVisible();
    expect(within(older!).getByText('1 script')).toBeVisible();
    expect(within(older!).getByText('6 images · 1 script')).toBeVisible();
    expect(within(older!).getByText('3 days')).toBeVisible();
    expect(within(newer!).getByText('New work')).toBeVisible();
    expect(within(newer!).getByText('Passed')).toBeVisible();
    expect(within(newer!).getByText('No images or scripts')).toBeVisible();
    expect(within(newer!).getByText('3 hours')).toBeVisible();
    expect(within(newer!).getByRole('link', { name: 'Open review of 雷劫重制 v1.0.0' }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.newer}`);
  });

  it('names who has each submission open, the viewer as You', () => {
    render(<ReviewQueue
      now={now}
      query={query()}
      queue={queue(['mod'], [
        row({
          submissionId: ids.older,
          submittedAt: '2026-07-19T00:00:00.000Z',
          reviewers: [
            { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan', viewer: false },
            { publisherId, displayName: '雷霆工作室', username: 'thunder', viewer: true },
          ],
        }),
        row({ submissionId: ids.newer, submittedAt: '2026-07-21T21:00:00.000Z' }),
      ])}
    />);

    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Reviewer' })).toBeVisible();
    const [older, newer] = within(table).getAllByRole('row').slice(1);
    // The board names each reviewer and says who is reviewing; the @username is the item's title.
    expect(within(older!).getByText('墨轩')).toBeVisible();
    expect(within(older!).getByTitle('@moxuan')).toBeVisible();
    expect(within(older!).getByText('You')).toBeVisible();
    expect(within(newer!).getByText('No one has it open')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Waiting submissions' }))
      .getByRole('link', { name: /墨轩 is reviewing, You're reviewing/u }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
  });

  it('opens each review from a phone row', () => {
    render(<ReviewQueue now={now} query={query()} queue={queue(['mod'])} />);

    const rows = within(screen.getByRole('list', { name: 'Waiting submissions' }));
    expect(rows.getByRole('link', { name: /雷劫重制.*v1\.0\.0 · New work · 雷霆工作室.*3 days/u }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
  });

  it('says when a lane holds nothing', () => {
    render(<ReviewQueue now={now} query={query({ lane: 'stale' })} queue={queue(['mod'], [])} />);

    expect(screen.getByText('No waiting submission matches this view.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

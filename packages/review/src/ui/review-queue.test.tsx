/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ListReviewQueueQueryV1,
  ReviewQueueRowTransportV1,
  ReviewQueueTransportV1,
} from '@daoyuan/review/domain';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { messages } from './messages';
import { ReviewQueue } from './review-queue';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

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
    unavailable: [],
    nextCursor: null,
  };
}

function query(data: Partial<ListReviewQueueQueryV1['data']> = {}): ListReviewQueueQueryV1 {
  return { schemaVersion: 1, data: { packageType: 'all', lane: 'all', cursor: null, limit: 30, ...data } };
}

const olderUpdate = row({
  submissionId: ids.older,
  submittedAt: '2026-07-19T00:00:00.000Z',
  baseVersion: '2.4.1',
  checks: { warningCount: 2, infoCount: 1, staleReasons: ['catalog_changed'] },
  contents: { imageCount: 6, scriptCount: 1, regexCount: 0 },
});
const newerWork = row({ submissionId: ids.newer, submittedAt: '2026-07-21T21:00:00.000Z' });

function renderRows(...items: ReviewQueueRowTransportV1[]) {
  return render(<ReviewQueue now={now} query={query()} queue={queue(['mod'], items)} />);
}

/** The desktop table's body rows, oldest first. */
function tableRows(): HTMLElement[] {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1);
}

const phoneRows = () => within(screen.getByRole('list', { name: t('reviewqueue.waitingSubmissions') }));

describe('ReviewQueue capability filters', () => {
  it.each([
    [['mod'], false],
    [['mod', 'dlc'], true],
  ] as const)('projects allowed package filters for %j', (allowedTypes, hasDlc) => {
    render(<ReviewQueue now={now} query={query()} queue={queue([...allowedTypes])} />);

    const filters = within(screen.getByRole('group', { name: t('reviewqueue.type') }));
    expect(filters.getByRole('link', { name: t('typelabels.communityMod') }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod');
    const dlc = filters.queryByRole('link', { name: t('typelabels.officialDlc') });
    if (hasDlc) expect(dlc).toHaveAttribute('href', '/workshop/review?packageType=dlc');
    else expect(dlc).not.toBeInTheDocument();
  });
});

describe('ReviewQueue triage', () => {
  it('marks the current lane and counts it', () => {
    render(<ReviewQueue now={now} query={query({ packageType: 'mod', lane: 'overdue' })} queue={queue(['mod'])} />);

    const triage = within(screen.getByRole('group', { name: t('reviewqueue.triage') }));
    const overdue = triage.getByRole('link', { name: new RegExp(t('reviewqueue.overFortyEightHours'), 'u') });
    expect(overdue).toHaveAttribute('aria-current', 'true');
    expect(overdue).toHaveTextContent('1');
  });

  it('links each lane as a filter of the current type', () => {
    render(<ReviewQueue now={now} query={query({ packageType: 'mod', lane: 'overdue' })} queue={queue(['mod'])} />);

    const triage = within(screen.getByRole('group', { name: t('reviewqueue.triage') }));
    expect(triage.getByRole('link', { name: new RegExp(t('reviewqueue.withScripts'), 'u') }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod&lane=scripts');
    expect(triage.getByRole('link', { name: new RegExp(t('reviewqueue.waiting'), 'u') }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod');
  });
});

describe('ReviewQueue rows', () => {
  it('names the work and its publisher, without the package ID', () => {
    renderRows(olderUpdate);

    const [older] = tableRows();
    expect(within(older!).getByRole('link', { name: '雷劫重制' }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
    expect(within(older!).getByText(new RegExp(`^${t('reviewqueue.byPublisher', { value1: '雷霆工作室' })}`, 'u')))
      .toBeVisible();
    expect(within(older!).queryByText(`mod:${publisherId}.snow`)).not.toBeInTheDocument();
  });

  it('describes an update by its base version, checks, contents and wait', () => {
    renderRows(olderUpdate);

    const [older] = tableRows();
    expect(within(older!).getByText(t('reviewqueue.updateFrom', { value1: '2.4.1' }))).toBeVisible();
    expect(within(older!).getByText(t('reviewqueue.warnings', { count: 2 }))).toBeVisible();
    expect(within(older!).getByText(t('reviewqueue.dependenciesChanged'))).toBeVisible();
    expect(within(older!).getByText(t('reviewqueue.script', { count: 1 }))).toBeVisible();
    expect(within(older!).getByText(
      `${t('reviewqueue.images', { count: 6 })} · ${t('reviewqueue.script', { count: 1 })}`,
    )).toBeVisible();
    expect(within(older!).getByText('3 days')).toBeVisible();
  });

  it('describes new work that passed its checks and has no images or scripts', () => {
    renderRows(newerWork);

    const [newer] = tableRows();
    expect(within(newer!).getByText(t('reviewqueue.newWork'))).toBeVisible();
    expect(within(newer!).getByText(t('reviewqueue.passed'))).toBeVisible();
    expect(within(newer!).getByText(t('reviewqueue.noImagesOrScripts'))).toBeVisible();
    expect(within(newer!).getByText('3 hours')).toBeVisible();
  });

  it('opens a review from its row action', () => {
    renderRows(newerWork);

    const [newer] = tableRows();
    expect(within(newer!).getByRole('link', { name: t('reviewqueue.openReviewOf', { value1: '雷劫重制 v1.0.0' }) }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.newer}`);
  });

  describe('reviewers', () => {
    const watched = row({
      submissionId: ids.older,
      submittedAt: '2026-07-19T00:00:00.000Z',
      reviewers: [
        { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan', viewer: false },
        { publisherId, displayName: '雷霆工作室', username: 'thunder', viewer: true },
      ],
    });

    it('names who has each submission open, the viewer as You', () => {
      renderRows(watched, newerWork);

      expect(within(screen.getByRole('table')).getByRole('columnheader', { name: t('reviewqueue.reviewer') })).toBeVisible();
      const [older, newer] = tableRows();
      // The board names each reviewer and says who is reviewing; the @username is the item's title.
      expect(within(older!).getByText('墨轩')).toBeVisible();
      expect(within(older!).getByTitle('@moxuan')).toBeVisible();
      expect(within(older!).getByText(t('reviewqueue.you'))).toBeVisible();
      expect(within(newer!).getByText(t('reviewqueue.noOneHasItOpen'))).toBeInTheDocument();
    });

    it('says who is reviewing in the phone row link', () => {
      renderRows(watched);

      const reviewing = `${t('reviewqueue.reviewing', { value1: '墨轩' })}, ${t('reviewqueue.youAreReviewing')}`;
      expect(phoneRows().getByRole('link', { name: new RegExp(reviewing, 'u') }))
        .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
    });
  });

  it('opens each review from a phone row that names the work, its kind, publisher and wait', () => {
    render(<ReviewQueue now={now} query={query()} queue={queue(['mod'])} />);

    expect(phoneRows().getByRole('link', { name: new RegExp(`雷劫重制.*v1\\.0\\.0 · ${t('reviewqueue.newWork')} · 雷霆工作室.*3 days`, 'u') }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.older}`);
  });

  describe('unverifiable rows', () => {
    const unavailable = { submissionId: ids.older, submittedAt: '2026-07-18T00:00:00.000Z' };

    it('names an unverifiable row by ID beside the verified rows, without opening it', () => {
      render(<ReviewQueue now={now} query={query()} queue={{ ...queue(['mod'], [newerWork]), unavailable: [unavailable] }} />);

      const notice = screen.getByText(t('desklist.unavailableRow', { count: 1 })).closest('section')!;
      expect(within(notice).getByText(ids.older)).toBeVisible();
      expect(within(notice).queryByRole('link')).not.toBeInTheDocument();
      expect(tableRows()).toHaveLength(1);
      // It still waits, so the queue's oldest wait is its own.
      expect(screen.getByRole('link', { name: new RegExp(t('reviewqueue.oldestWaited', { value1: '4 days' }), 'u') }))
        .toBeVisible();
    });

    it('does not call a page empty when every row on it is unverifiable', () => {
      render(<ReviewQueue now={now} query={query()} queue={{ ...queue(['mod'], []), unavailable: [unavailable] }} />);

      expect(screen.getByText(t('desklist.unavailableRow', { count: 1 }))).toBeVisible();
      expect(screen.queryByText(t('reviewqueue.noPendingSubmissions'))).not.toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
  });

  it('says when a lane holds nothing', () => {
    render(<ReviewQueue now={now} query={query({ lane: 'stale' })} queue={queue(['mod'], [])} />);

    expect(screen.getByText(t('reviewqueue.noWaitingSubmissionMatchesThisView'))).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

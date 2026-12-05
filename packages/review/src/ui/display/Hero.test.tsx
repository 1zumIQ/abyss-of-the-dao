/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Hero, type HeroProps } from './Hero';
import { messages } from './messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

const submission = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  packageId: 'mod:pub_v1_test.snow',
  displayName: '雪原物语',
  version: '1.2.0',
  packageType: 'mod' as const,
  owner: { kind: 'community' as const, publisherId: 'pub_v1_author' },
  submittedAt: '2026-09-15T12:00:00.000Z',
};

const owner = () => screen.getByText(new RegExp(`^${t('reviewhero.owner')}`, 'u'));

describe('Hero', () => {
  it('names the work with its type, version and identifiers', () => {
    render(<Hero decision={null} submission={submission} />);

    expect(screen.getByRole('heading', { level: 1, name: '雪原物语' })).toBeVisible();
    expect(screen.getByText(translate(releasePresentationMessages, 'en', 'community_mod_long'))).toBeVisible();
    expect(screen.getByText('v1.2.0')).toBeVisible();
    expect(screen.getByTitle(submission.packageId)).toHaveTextContent(/^snow$/u);
    expect(screen.getAllByText(submission.submissionId).length).toBeGreaterThan(0);
  });

  it('shows the summary and theme tags', () => {
    render(<Hero decision={null} submission={submission} summary="这是一个精彩的雪原故事模组。" tags={['story', 'visual']} />);

    expect(screen.getByText('这是一个精彩的雪原故事模组。')).toBeVisible();
    expect(screen.getByText(workshopPackageTagLabel('story'))).toBeVisible();
    expect(screen.getByText(workshopPackageTagLabel('visual'))).toBeVisible();
  });

  it('offers no workspace action of its own', () => {
    render(<Hero decision={null} submission={submission} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('names the owner by publisher ID when no profile is known', () => {
    render(<Hero decision={null} submission={submission} />);

    expect(owner()).toHaveTextContent('pub_v1_author');
  });

  it('names the owner by name and @username instead of the publisher ID', () => {
    render(
      <Hero
        decision={null}
        publisher={{ publisherId: 'pub_v1_author', displayName: '清风', username: 'qingfeng' }}
        submission={submission}
      />,
    );

    expect(owner()).toHaveTextContent('清风 @qingfeng');
    expect(screen.queryByText(/pub_v1_author/u)).not.toBeInTheDocument();
  });

  it('dates the submission with a machine-readable time', () => {
    render(<Hero decision={null} submission={submission} />);

    expect(screen.getByText(new RegExp(`^${t('reviewhero.submittedAt')} `, 'u')))
      .toHaveAttribute('datetime', submission.submittedAt);
  });

  it.each<{ decision: HeroProps['decision']; status: keyof typeof messages.en }>([
    { decision: null, status: 'reviewhero.awaitingReview' },
    {
      decision: {
        reviewer: { role: 'moderator' },
        outcome: 'approved',
        decidedAt: '2026-09-15T13:00:00.000Z',
        note: '符合发布标准',
        releasePublication: { releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789c01', status: 'succeeded' },
      },
      status: 'reviewhero.passed',
    },
    {
      decision: {
        reviewer: { role: 'moderator' },
        outcome: 'rejected',
        decidedAt: '2026-09-15T13:00:00.000Z',
        reason: '存在违规字符',
        feedbackCount: 1,
      },
      status: 'reviewdecision.rejected',
    },
  ])('shows the review status $status', ({ decision, status }) => {
    render(<Hero decision={decision} submission={submission} />);

    expect(screen.getByText(t(status))).toBeVisible();
  });
});

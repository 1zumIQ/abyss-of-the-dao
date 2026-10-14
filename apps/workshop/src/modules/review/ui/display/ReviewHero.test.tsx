/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReviewHero } from './ReviewHero';

describe('ReviewHero', () => {
  const submission = {
    submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
    packageId: 'mod:pub_v1_test.snow',
    displayName: '雪原物语',
    version: '1.2.0',
    packageType: 'mod' as const,
    owner: { kind: 'community' as const, publisherId: 'pub_v1_author' },
    submittedAt: '2026-09-15T12:00:00.000Z',
  };

  it('renders submission identity, badges, summary and tags without duplicated counts', () => {
    render(
      <ReviewHero
        decision={null}
        submission={submission}
        summary="这是一个精彩的雪原故事模组。"
        tags={['story', 'visual']}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原物语' })).toBeInTheDocument();
    expect(screen.getByText("Community MOD")).toBeInTheDocument();
    expect(screen.getByText('v1.2.0')).toBeInTheDocument();
    expect(screen.getByText("Awaiting review")).toBeInTheDocument();
    expect(screen.getByText('mod:pub_v1_test.snow')).toBeInTheDocument();
    expect(screen.getAllByText('01890d57-02d8-7cc1-98a1-123456789a01').length).toBeGreaterThan(0);
    expect(screen.getByText('这是一个精彩的雪原故事模组。')).toBeInTheDocument();
    expect(screen.getByText('Story')).toBeInTheDocument();
    expect(screen.getByText('Visuals')).toBeInTheDocument();

    const jumpLink = screen.getByRole('link', { name: "Go to review decision" });
    expect(jumpLink).toHaveAttribute('href', '#review-section-decision');

    expect(screen.getByText(/pub_v1_author/u)).toBeInTheDocument();
    // ReviewIndexNav owns content counts; the hero does not repeat them.
    expect(screen.queryByText(/\d+ entries/iu)).not.toBeInTheDocument();
  });

  it('reflects approved or rejected decision outcomes in badges', () => {
    const { rerender } = render(
      <ReviewHero
        decision={{
          reviewer: { role: 'moderator' },
          outcome: 'approved',
          decidedAt: '2026-09-15T13:00:00.000Z',
          note: '符合发布标准',
          releasePublication: {
            releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789c01',
            status: 'succeeded',
          },
        }}
        submission={submission}
      />,
    );

    expect(screen.getByText("Passed")).toBeInTheDocument();

    rerender(
      <ReviewHero
        decision={{
          reviewer: { role: 'moderator' },
          outcome: 'rejected',
          decidedAt: '2026-09-15T13:00:00.000Z',
          reason: '存在违规字符',
          feedbackCount: 1,
        }}
        submission={submission}
      />,
    );

    expect(screen.getByText("Rejected")).toBeInTheDocument();
  });
});

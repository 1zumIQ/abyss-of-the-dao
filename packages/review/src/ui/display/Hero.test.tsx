/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Hero } from './Hero';

describe('Hero', () => {
  const submission = {
    submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
    packageId: 'mod:pub_v1_test.snow',
    displayName: '雪原物语',
    version: '1.2.0',
    packageType: 'mod' as const,
    owner: { kind: 'community' as const, publisherId: 'pub_v1_author' },
    submittedAt: '2026-09-15T12:00:00.000Z',
  };

  it('renders identity, badges, summary and tags without a duplicate workspace action', () => {
    render(
      <Hero
        decision={null}
        submission={submission}
        summary="这是一个精彩的雪原故事模组。"
        tags={['story', 'visual']}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原物语' })).toBeInTheDocument();
    expect(screen.getByText('Community MOD')).toBeInTheDocument();
    expect(screen.getByText('v1.2.0')).toBeInTheDocument();
    expect(screen.getByText('Awaiting review')).toBeInTheDocument();
    expect(screen.getByText('snow')).toHaveAttribute('title', 'mod:pub_v1_test.snow');
    expect(screen.getAllByText(submission.submissionId).length).toBeGreaterThan(0);
    expect(screen.getByText('这是一个精彩的雪原故事模组。')).toBeInTheDocument();
    expect(screen.getByText('Story')).toBeInTheDocument();
    expect(screen.getByText('Visuals')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /review workspace/i }))
      .not.toBeInTheDocument();
    expect(screen.getByText('Owner: pub_v1_author')).toBeInTheDocument();
  });

  it('names the owner by name and @username instead of the publisher ID', () => {
    render(
      <Hero
        decision={null}
        publisher={{ publisherId: 'pub_v1_author', displayName: '清风', username: 'qingfeng' }}
        submission={submission}
      />,
    );

    expect(screen.getByText(/^Owner:/u)).toHaveTextContent('Owner: 清风 @qingfeng');
    expect(screen.queryByText(/pub_v1_author/u)).not.toBeInTheDocument();
    expect(screen.getByText(/^Submitted at /u))
      .toHaveAttribute('datetime', submission.submittedAt);
  });

  it('reflects approved or rejected decision outcomes in badges', () => {
    const { rerender } = render(
      <Hero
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
      <Hero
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

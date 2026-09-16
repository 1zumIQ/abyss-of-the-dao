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

  const contentSummary = {
    dependencyCount: 1,
    conflictCount: 0,
    entryCount: 5,
    styleCount: 2,
    assetCount: 3,
    hasReadme: true,
    openingPresetCount: 1,
  };

  it('renders submission header, badges, summary, tags and jump to decision action', () => {
    render(
      <ReviewHero
        contentSummary={contentSummary}
        decision={null}
        submission={submission}
        summary="这是一个精彩的雪原故事模组。"
        tags={['story', 'visual']}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原物语' })).toBeInTheDocument();
    expect(screen.getByText('社区 MOD')).toBeInTheDocument();
    expect(screen.getByText('v1.2.0')).toBeInTheDocument();
    expect(screen.getByText('待审核')).toBeInTheDocument();
    expect(screen.getByText('mod:pub_v1_test.snow')).toBeInTheDocument();
    expect(screen.getAllByText('01890d57-02d8-7cc1-98a1-123456789a01').length).toBeGreaterThan(0);
    expect(screen.getByText('这是一个精彩的雪原故事模组。')).toBeInTheDocument();
    expect(screen.getByText('剧情')).toBeInTheDocument();
    expect(screen.getByText('美化')).toBeInTheDocument();

    const jumpLink = screen.getByRole('link', { name: '前往审核决定' });
    expect(jumpLink).toHaveAttribute('href', '#review-section-decision');

    expect(screen.getByText(/pub_v1_author/u)).toBeInTheDocument();
    expect(screen.getByText(/5 项条目/u)).toBeInTheDocument();
    expect(screen.getByText(/3 个图片/u)).toBeInTheDocument();
    expect(screen.getByText(/2 项样式/u)).toBeInTheDocument();
    expect(screen.getByText(/1 项开局预设/u)).toBeInTheDocument();
  });

  it('reflects approved or rejected decision outcomes in badges', () => {
    const { rerender } = render(
      <ReviewHero
        contentSummary={contentSummary}
        decision={{
          reviewer: { role: 'moderator', label: '审核员' },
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

    expect(screen.getByText('已通过')).toBeInTheDocument();

    rerender(
      <ReviewHero
        contentSummary={contentSummary}
        decision={{
          reviewer: { role: 'moderator', label: '审核员' },
          outcome: 'rejected',
          decidedAt: '2026-09-15T13:00:00.000Z',
          reason: '存在违规字符',
          feedbackCount: 1,
        }}
        submission={submission}
      />,
    );

    expect(screen.getByText('已驳回')).toBeInTheDocument();
  });
});

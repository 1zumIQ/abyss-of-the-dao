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
    expect(document.querySelector('.c-review-hero__badges')).toBeInTheDocument();
    const badges = document.querySelectorAll('.c-review-hero__badges [data-slot="badge"]');
    expect(badges).toHaveLength(3);
    for (const badge of badges) {
      expect(badge).toHaveClass('h-6', 'px-2.5', 'py-0');
      expect(badge).not.toHaveAttribute('size');
    }
    expect(document.querySelectorAll('.c-review-hero__identifier-label')).toHaveLength(2);
    const packageRow = screen.getByText('mod:pub_v1_test.snow').closest('p');
    const submissionRow = screen.getAllByText('01890d57-02d8-7cc1-98a1-123456789a01')[0]?.closest('p');
    expect(packageRow?.parentElement).toHaveClass('c-review-hero__identifiers');
    expect(packageRow?.nextElementSibling).toBe(submissionRow);
    expect(packageRow?.parentElement?.nextElementSibling).toBeNull();
    expect(screen.getByText('这是一个精彩的雪原故事模组。')).toBeInTheDocument();
    expect(screen.getByText('Story')).toBeInTheDocument();
    expect(screen.getByText('Visuals')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /review workspace/i }))
      .not.toBeInTheDocument();
    const metadata = screen.getByText(/pub_v1_author/u).closest('.c-pub-hero__meta');
    expect(metadata?.previousElementSibling).toBe(packageRow?.parentElement?.parentElement);
    expect(metadata?.textContent).toContain('Owner: pub_v1_author');
    expect(metadata?.textContent).toContain('Submitted at ');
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

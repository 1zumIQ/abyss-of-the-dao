/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewQueueTransportV1 } from '@daoyuan/review/domain';

import { ReviewQueue } from './review-queue';

vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    replace: _replace,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null; replace?: boolean }) => (
    <a {...props}>{children}</a>
  ),
}));

const ids = Object.freeze({
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
});
const publisherId = `pub_v1_${'b'.repeat(32)}`;

function queue(
  allowedPackageTypes: ReviewQueueTransportV1['allowedPackageTypes'],
): ReviewQueueTransportV1 {
  return {
    allowedPackageTypes,
    items: [{
      submissionId: ids.submissionId,
      packageId: `mod:${publisherId}.snow`,
      version: '1.0.0',
      packageType: 'mod',
      displayName: 'Snow',
      owner: { kind: 'community', publisherId },
      submittedAt: '2026-07-19T00:00:00.000Z',
    }],
    nextCursor: null,
  };
}

describe('ReviewQueue capability filters', () => {
  it.each([
    [['mod'], false],
    [['mod', 'dlc'], true],
  ] as const)('projects allowed package filters for %j', (allowedTypes, hasDlc) => {
    render(
      <ReviewQueue
        packageType="all"
        queue={queue([...allowedTypes])}
      />,
    );

    const filters = within(screen.getByRole('navigation', { name: "Review type filter" }));
    expect(filters.getByRole('link', { name: "Community MOD" }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod');
    expect(filters.queryByRole('link', { name: "Official DLC" }) !== null).toBe(hasDlc);
    if (hasDlc) expect(filters.getByRole('link', { name: "Official DLC" }))
      .toHaveAttribute('href', '/workshop/review?packageType=dlc');
    expect(screen.getByRole('link', { name: "Open review" }))
      .toHaveAttribute('href', `/workshop/review/submissions/${ids.submissionId}`);
  });
});

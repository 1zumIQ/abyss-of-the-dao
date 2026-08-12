import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewQueueTransportV1 } from '@/modules/review/domain';

import { ReviewQueue } from './review-queue';

vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a data-next-link="" {...props}>{children}</a>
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
      advisoryClaim: {
        claimed: false,
        expiresAt: null,
        ownedByViewer: false,
        releaseToken: null,
      },
    }],
    nextCursor: null,
  };
}

describe('ReviewQueue capability filters', () => {
  it('does not offer the DLC filter to a MOD-only moderator', () => {
    const markup = renderToStaticMarkup(
      <ReviewQueue
        nextHref={null}
        packageType="all"
        queue={queue(['mod'])}
      />,
    );

    expect(markup).toContain('/workshop/review?packageType=mod');
    expect(markup).not.toContain('/workshop/review?packageType=dlc');
    expect(markup).toContain('data-next-link');
  });

  it('offers the DLC filter when the server projects that capability', () => {
    const markup = renderToStaticMarkup(
      <ReviewQueue
        nextHref={null}
        packageType="all"
        queue={queue(['mod', 'dlc'])}
      />,
    );

    expect(markup).toContain('/workshop/review?packageType=dlc');
  });
});

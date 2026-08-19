/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewClaimTransportV1 } from '@/modules/review/domain';

import { ReviewClaimControl } from './claim-control';

vi.mock('@/modules/shell/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui')>(),
  sendWorkshopMutation: vi.fn(),
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const claimId = '01890d57-02d8-7cc1-98a1-123456789a02';
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const expiresAt = '2026-08-19T14:00:00.000Z';

function renderControl(claim: ReviewClaimTransportV1) {
  return render(
    <ReviewClaimControl
      initialClaim={claim}
      mutationToken={mutationToken}
      submissionId={submissionId}
    />,
  );
}

describe('ReviewClaimControl labels', () => {
  it('offers 领取审核 when nobody holds the claim', () => {
    renderControl({
      claimed: false,
      expiresAt: null,
      ownedByViewer: false,
      releaseToken: null,
    });

    expect(screen.getByRole('button', { name: '领取审核' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消领取' }))
      .not.toBeInTheDocument();
  });

  it('offers 延长领取 and 取消领取 when the viewer holds the claim', () => {
    renderControl({
      claimed: true,
      expiresAt,
      ownedByViewer: true,
      releaseToken: { claimId, claimGeneration: 1 },
    });

    expect(screen.getByRole('button', { name: '延长领取' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消领取' })).toBeInTheDocument();
  });

  it('offers 接管审核 without a release action when another reviewer holds the claim', () => {
    renderControl({
      claimed: true,
      expiresAt,
      ownedByViewer: false,
      releaseToken: null,
    });

    expect(screen.getByRole('button', { name: '接管审核' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消领取' }))
      .not.toBeInTheDocument();
  });
});

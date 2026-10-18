/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';

import { ReleaseGovernance } from './release-governance';

const mocks = vi.hoisted(() => ({ moderationAction: vi.fn() }));

vi.mock('./actions/release-moderation-action', () => ({
  ReleaseModerationAction: (props: unknown) => {
    mocks.moderationAction(props);
    return null;
  },
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39c02';
const packageId = 'dlc:daoyuan.snow';
const releases: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    packageRecordId,
    packageId,
    packageType: 'dlc',
    ownerPublisherId: null,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'withdrawn',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  },
  items: [{
    releaseId,
    version: '1.2.3',
    publishedAt: '2026-07-19T01:00:00.000Z',
    availability: 'yanked',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
    yankedAt: '2026-07-20T01:00:00.000Z',
  }],
  nextCursor: null,
};

beforeEach(() => {
  mocks.moderationAction.mockReset();
});

describe('ReleaseGovernance', () => {
  it('renders exact release authority inside a withdrawn package', () => {
    render(<ReleaseGovernance nextHref={null} releases={releases} />);

    expect(screen.getByText('内容包已下架')).toBeInTheDocument();
    expect(screen.getByText('已撤下')).toBeInTheDocument();
    expect(screen.getByText(/仍可单独调整每个正式版本是否公开/u))
      .toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回内容管理' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(mocks.moderationAction).toHaveBeenCalledWith({
      availability: 'yanked',
      availabilityRevision: 1,
      availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
      disabled: false,
      packageId,
      packageRecordId,
      releaseId,
      version: '1.2.3',
    });
  });
});

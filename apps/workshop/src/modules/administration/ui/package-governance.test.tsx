/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPackageGovernanceReadModelV1 } from '@/modules/moderation/domain';

import { PackageGovernance } from './package-governance';

const mocks = vi.hoisted(() => ({ moderationAction: vi.fn() }));

vi.mock('./actions/package-moderation-action', () => ({
  PackageModerationAction: (props: unknown) => {
    mocks.moderationAction(props);
    return null;
  },
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = 'dlc:daoyuan.snow';

const packages: WorkshopPackageGovernanceReadModelV1 = {
  items: [{
    packageRecordId,
    packageId,
    packageType: 'dlc',
    ownerPublisherId: null,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
    deletedAt: null,
    updatedAt: '2026-07-20T01:00:00.000Z',
    latestRelease: {
      version: '1.0.0',
      publishedAt: '2026-07-19T00:00:00.000Z',
    },
    releaseCount: 1,
  }],
  nextCursor: null,
};

beforeEach(() => {
  mocks.moderationAction.mockReset();
});

describe('PackageGovernance', () => {
  it('renders governance truth and passes the exact availability token to mutations', () => {
    render(
      <PackageGovernance
        deletion="all"
        nextHref={null}
        packages={packages}
        packageType="all"
      />,
    );

    expect(screen.getByText('上架状态')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '可用' })).toBeInTheDocument();
    expect(screen.queryByText('公开状态')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '管理版本' })).toHaveAttribute(
      'href',
      `/workshop/admin/packages/${packageRecordId}`,
    );
    expect(mocks.moderationAction).toHaveBeenCalledWith({
      availability: 'available',
      availabilityRevision: 8,
      availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      disabled: false,
      packageId,
      packageRecordId,
    });
  });
});

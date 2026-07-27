/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherReleaseHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';

import { PublisherDetail } from './publisher-detail';

const mocks = vi.hoisted(() => ({ moderationAction: vi.fn() }));

vi.mock('./actions/package-moderation-action', () => ({
  PackageModerationAction: (props: unknown) => {
    mocks.moderationAction(props);
    return null;
  },
}));

vi.mock('./actions/publisher-security-actions', () => ({
  PublisherSecurityActions: () => null,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = `mod:${publisherId}.snow`;

const publisher: WorkshopPublisherDetailReadModelV1 = {
  publisherId,
  securityRevision: 4,
  username: 'snow',
  displayName: 'Snow',
  status: 'active',
  roles: [],
  createdAt: '2026-07-18T00:00:00.000Z',
  updatedAt: '2026-07-20T01:00:00.000Z',
  lastSeenAt: '2026-07-20T01:00:00.000Z',
  viewerIsTarget: false,
  packageCount: 1,
  publishedPackageCount: 1,
  releaseCount: 2,
};

const punishments: WorkshopPublisherPunishmentHistoryReadModelV1 = {
  publisherId,
  securityRevision: 4,
  items: [],
  nextCursor: null,
};

const roleHistory: WorkshopPublisherRoleHistoryReadModelV1 = {
  publisherId,
  securityRevision: 4,
  currentRoles: [],
  items: [],
  nextCursor: null,
};

function releaseHistory(
  overrides: Partial<WorkshopPublisherReleaseHistoryReadModelV1['items'][number]> = {},
): WorkshopPublisherReleaseHistoryReadModelV1 {
  const shared = {
    packageRecordId,
    packageId,
    availability: 'available' as const,
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
    deletedAt: null,
    updatedAt: '2026-07-20T01:00:00.000Z',
  };
  return {
    publisherId,
    items: [{
      ...shared,
      version: '2.0.0',
      publishedAt: '2026-07-19T00:00:00.000Z',
    }, {
      ...shared,
      version: '1.0.0',
      publishedAt: '2026-07-18T00:00:00.000Z',
      ...overrides,
    }],
    nextCursor: null,
  };
}

function props(
  releases = releaseHistory(),
  roles = roleHistory,
) {
  return {
    publisher,
    punishments,
    releases,
    roleHistory: roles,
    nextHrefs: { punishments: null, releases: null, roles: null },
  } as const;
}

beforeEach(() => {
  mocks.moderationAction.mockReset();
});

describe('PublisherDetail package governance', () => {
  it('passes one consistent exact availability token for a grouped package', () => {
    render(<PublisherDetail {...props()} />);

    expect(screen.getByText('可用')).toBeInTheDocument();
    expect(screen.queryByText('公开')).not.toBeInTheDocument();
    expect(mocks.moderationAction).toHaveBeenCalledTimes(1);
    expect(mocks.moderationAction).toHaveBeenCalledWith({
      availability: 'available',
      availabilityRevision: 8,
      availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      disabled: false,
      packageId,
      packageRecordId,
    });
  });

  it('fails closed instead of selecting the first inconsistent package token', () => {
    expect(() => PublisherDetail(props(releaseHistory({
      availabilityRevision: 10,
      availabilityUpdatedAt: '2026-07-21T00:00:00.000Z',
      updatedAt: '2026-07-21T00:00:00.000Z',
    })))).toThrow(
      'Publisher release history contains inconsistent package availability tokens',
    );
  });

  it('distinguishes privileged CLI grants from the system bootstrap actor', () => {
    render(<PublisherDetail {...props(releaseHistory(), {
      ...roleHistory,
      currentRoles: ['admin'],
      items: [{
        eventId: '0198a111-2222-7333-8444-555555555551',
        actorPublisherId: null,
        action: 'granted',
        role: 'admin',
        reason: 'Privileged CLI role grant',
        beforeRoles: [],
        afterRoles: ['admin'],
        occurredAt: '2026-07-22T05:00:00.000Z',
      }, {
        eventId: '0198a111-2222-7333-8444-555555555552',
        actorPublisherId: null,
        action: 'bootstrap',
        role: 'admin',
        reason: null,
        beforeRoles: null,
        afterRoles: null,
        occurredAt: '2026-07-21T05:00:00.000Z',
      }],
    })} />);

    expect(screen.getByText('操作者：CLI 运维')).toBeInTheDocument();
    expect(screen.getByText('操作者：系统引导')).toBeInTheDocument();
  });
});

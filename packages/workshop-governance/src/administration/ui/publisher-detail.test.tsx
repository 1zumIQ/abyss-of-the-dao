/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherReleaseHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import { PublisherDetail } from './publisher-detail';

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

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
    pagers: { punishments: null, releases: null, roles: null },
  } as const;
}

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('PublisherDetail package governance', () => {
  it('offers one package mutation for multiple releases and submits their common token', async () => {
    render(<PublisherDetail {...props()} />);

    expect(screen.getAllByRole('button', { name: `Unlist ${packageId}` })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: `Unlist ${packageId}` }));
    fireEvent.change(screen.getByRole('textbox', { name: "Unlisting reason" }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(screen.getByRole('button', { name: `Confirm unlisting ${packageId}` }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/workshop/api/admin/packages/${packageRecordId}`);
    expect(JSON.parse(String(request?.body))).toMatchObject({
      data: {
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      },
    });
  });

  it('fails closed instead of selecting the first inconsistent package token', () => {
    const invalidProps = props(releaseHistory({
      availabilityRevision: 10,
      availabilityUpdatedAt: '2026-07-21T00:00:00.000Z',
      updatedAt: '2026-07-21T00:00:00.000Z',
    }));
    expect(() => render(<PublisherDetail {...invalidProps} />)).toThrow(
      /inconsistent.*availability tokens/u,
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

    expect(screen.getByText("Operator:CLI operations")).toBeInTheDocument();
    expect(screen.getByText("Operator:System bootstrap")).toBeInTheDocument();
  });
});

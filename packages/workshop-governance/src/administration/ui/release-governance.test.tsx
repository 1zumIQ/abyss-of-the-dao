/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { ReleaseGovernance } from './release-governance';

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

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
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('ReleaseGovernance', () => {
  it('restores an individual release inside a withdrawn package with its own token', async () => {
    render(<ReleaseGovernance releases={releases} />);

    expect(screen.getByText("Package unlisted")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Return to content management" }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    const target = `${packageId} v1.2.3`;
    fireEvent.click(screen.getByRole('button', { name: `Restore ${target}` }));
    fireEvent.change(screen.getByRole('textbox', { name: "Restoration reason" }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', { name: `Confirm restoration ${target}` }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}/restore`);
    expect(request?.method).toBe('POST');
    expect(JSON.parse(String(request?.body))).toEqual({
      schemaVersion: 1,
      data: {
        mutationId: expect.any(String),
        packageRecordId,
        reason: 'Appeal accepted',
        releaseId,
        expectedAvailability: 'yanked',
        expectedAvailabilityRevision: 1,
        expectedAvailabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
      },
    });
  });
});

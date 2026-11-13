/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPackageGovernanceReadModelV1 } from '@daoyuan/workshop-governance/moderation/domain';

import { PackageGovernance } from './package-governance';

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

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
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('PackageGovernance', () => {
  it('applies filters in place with the canonical list URL', () => {
    router.replace.mockClear();
    render(<PackageGovernance deletion="all" packages={packages} packageType="all" />);

    fireEvent.change(screen.getByRole('combobox', { name: "Content type" }), { target: { value: 'mod' } });
    fireEvent.change(screen.getByRole('combobox', { name: "Listing status" }), { target: { value: 'deleted' } });
    fireEvent.click(screen.getByRole('button', { name: "Filter" }));

    expect(router.replace).toHaveBeenCalledWith(
      '/workshop/admin/packages?packageType=mod&deletion=deleted',
      { scroll: false },
    );
  });

  it('submits the package availability token read by the page', async () => {
    render(
      <PackageGovernance
        deletion="all"
        packages={packages}
        packageType="all"
      />,
    );

    expect(screen.getByRole('link', { name: "Open authoring dashboard" }))
      .toHaveAttribute('href', '/workshop/dashboard');

    expect(screen.getByRole('link', { name: "Manage versions" })).toHaveAttribute(
      'href',
      `/workshop/admin/packages/${packageRecordId}`,
    );
    fireEvent.click(screen.getByRole('button', { name: `Unlist ${packageId}` }));
    fireEvent.change(screen.getByRole('textbox', { name: "Unlisting reason" }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(screen.getByRole('button', { name: `Confirm unlisting ${packageId}` }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/workshop/api/admin/packages/${packageRecordId}`);
    expect(request?.method).toBe('DELETE');
    expect(JSON.parse(String(request?.body))).toEqual({
      schemaVersion: 1,
      data: {
        mutationId: expect.any(String),
        packageRecordId,
        reason: 'Policy violation',
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      },
    });
  });
});

/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { ReleaseGovernance } from './release-governance';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39c02';
const packageId = 'dlc:daoyuan.snow';
const moderator = {
  publisherId: `pub_v1_${'c'.repeat(32)}`,
  displayName: 'Moderator',
  username: 'moderator',
};
const releases: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    packageRecordId,
    packageId,
    packageType: 'dlc',
    title: 'Snow',
    publisher: null,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    latestVersion: '1.2.3',
    releaseCount: 1,
    wikiEntryCount: 0,
    availability: 'withdrawn',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
    unlistedBy: moderator,
  },
  items: [{
    releaseId,
    version: '1.2.3',
    publishedAt: '2026-07-19T01:00:00.000Z',
    availability: 'yanked',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
    withdrawnBy: moderator,
  }],
  nextCursor: null,
};

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const modPackageId = `mod:${publisherId}.azure_cloud_sect`;
const modReleases: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    ...releases.package,
    packageId: modPackageId,
    packageType: 'mod',
    title: '青云宗扩展',
    publisher: { publisherId, displayName: '清风', username: 'qingfeng' },
    latestVersion: '0.9.4',
    releaseCount: 2,
    wikiEntryCount: 23,
    availability: 'available',
    availabilityRevision: 2,
    unlistedBy: null,
  },
  items: [{
    releaseId,
    version: '0.9.4',
    publishedAt: '2026-07-19T01:00:00.000Z',
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
    withdrawnBy: null,
  }, {
    releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39c03',
    version: '0.9.3',
    publishedAt: '2026-07-18T01:00:00.000Z',
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-18T01:00:00.000Z',
    withdrawnBy: null,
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

    expect(screen.getByRole('heading', { level: 1, name: 'Snow' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Works' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.getByText('Official platform content')).toBeInTheDocument();
    expect(screen.getByText('Unlisted')).toBeInTheDocument();
    expect(screen.getByText(/^Moderator unlisted this work on /u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Snow' })).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Open in public directory' })).toBeNull();
    const table = within(screen.getByRole('table'));
    // The board shows only the status time; who withdrew the version stays in the audit history.
    expect(table.queryByText('by Moderator')).toBeNull();
    const target = 'Snow v1.2.3';
    fireEvent.click(table.getByRole('button', { name: `Restore ${target}` }));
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

  it('names a work by its title and publisher, with its facts, tabs and versions', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    expect(screen.getByRole('heading', { level: 1, name: '青云宗扩展' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '清风' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${publisherId}`);
    expect(screen.getByText('@qingfeng')).toBeInTheDocument();
    expect(screen.getByTitle(modPackageId)).toHaveTextContent(
      'Package IDmod:pub_v1_aaaa…aaaa.azure_cloud_sect',
    );
    expect(screen.getByRole('button', { name: 'Copy package ID' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in public directory/u })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlist 青云宗扩展' })).toBeEnabled();

    const facts = screen.getByText('Published versions').closest('dl')!;
    expect(within(facts).getByText('v0.9.4')).toBeInTheDocument();
    expect(within(facts).getByText('2')).toBeInTheDocument();

    const tabs = within(screen.getByRole('navigation', { name: '青云宗扩展' }));
    expect(tabs.getByRole('link', { name: 'Versions 2' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Wiki entries 23' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}/wiki`);

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByText('Latest')).toBeInTheDocument();
    expect(within(rows[2]!).queryByText('Latest')).toBeNull();
    expect(within(rows[1]!).getByRole('button', { name: 'Withdraw 青云宗扩展 v0.9.4' })).toBeEnabled();
    expect(within(rows[1]!).getByRole('button', { name: 'More for v0.9.4' })).toBeEnabled();
    expect(within(screen.getByRole('list', { name: 'Versions' })).getAllByRole('listitem'))
      .toHaveLength(2);
  });

  it('pauses every action while the page data is stale', () => {
    render(<ReleaseGovernance actionsDisabled releases={modReleases} />);

    expect(screen.getByRole('button', { name: 'Unlist 青云宗扩展' })).toBeDisabled();
    const table = within(screen.getByRole('table'));
    expect(table.getByRole('button', { name: 'Withdraw 青云宗扩展 v0.9.4' })).toBeDisabled();
    expect(table.getByRole('button', { name: 'More for v0.9.4' })).toBeDisabled();
  });
});

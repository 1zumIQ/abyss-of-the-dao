/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { messages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';
import { ReleaseGovernance } from './release-governance';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);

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

/** The value a fact bar shows for `label`. */
function fact(label: string) {
  const term = screen.getAllByRole('term').find((candidate) => candidate.textContent === label);
  return term?.nextElementSibling;
}

describe('ReleaseGovernance for an unlisted official work', () => {
  it('names the work as official and unlisted, leading back to Works', () => {
    render(<ReleaseGovernance releases={releases} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Snow' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tShared('packagegovernance.works') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.getByText(t('packagegovernance.officialPlatformContent'))).toBeInTheDocument();
    expect(screen.getByText(tShared('unlisted'))).toBeInTheDocument();
  });

  it('says who unlisted the work and when', () => {
    render(<ReleaseGovernance releases={releases} />);

    // The interpolated moderator and time are the behaviour here.
    const [lead] = t('releasegovernance.unlistedBy', { name: 'Moderator', date: '{date}' }).split('{date}');
    expect(screen.getByText((_, element) => (
      element?.tagName === 'P'
      && element.textContent?.startsWith(lead!) === true
      && element.textContent.includes('Jul 20, 2026')
    ))).toBeInTheDocument();
  });

  it('offers restoring the work and no public page', () => {
    render(<ReleaseGovernance releases={releases} />);

    expect(screen.getByRole('button', { name: `${t('packagemoderationaction.restore')} Snow` })).toBeEnabled();
    expect(screen.queryByRole('link', { name: t('packagegovernance.openInPublicDirectory') })).toBeNull();
  });

  it('keeps who withdrew a version off the board', () => {
    render(<ReleaseGovernance releases={releases} />);

    // The board shows only the status time; who withdrew the version stays in the audit history.
    expect(within(screen.getByRole('table')).queryByText(/Moderator/u)).toBeNull();
  });

  it('restores an individual release inside a withdrawn package with its own token', async () => {
    render(<ReleaseGovernance releases={releases} />);

    const target = 'Snow v1.2.3';
    fireEvent.click(within(screen.getByRole('table')).getByRole('button', {
      name: `${t('packagemoderationaction.restore')} ${target}`,
    }));
    fireEvent.change(screen.getByRole('textbox', { name: t('packagemoderationaction.restorationReason') }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', { name: `${t('packagemoderationaction.confirmRestoration')} ${target}` }));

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

describe('ReleaseGovernance package ID chip', () => {
  let test: TestRunner;

  beforeEach(() => {
    test = makeTestRunner();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } });
  });

  afterEach(async () => {
    await test.dispose();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('confirms a copied package ID beside it for 1.6 seconds', async () => {
    render(<EffectRunnerProvider runner={test.runner}><ReleaseGovernance releases={modReleases} /></EffectRunnerProvider>);
    fireEvent.click(screen.getByRole('button', { name: t('packagegovernance.copyPackageId') }));
    const copied = tShared('administrationlist.copied');
    await screen.findByText(copied);

    await act(() => test.advance('1599 millis'));
    expect(screen.getByText(copied)).toBeInTheDocument();
    await act(() => test.advance('1 millis'));
    expect(screen.queryByText(copied)).not.toBeInTheDocument();
  });
});

describe('ReleaseGovernance for an available community work', () => {
  const unlistLabel = `${t('packagemoderationaction.unlist')} 青云宗扩展`;
  const withdrawLabel = `${t('releasemoderationaction.withdraw')} 青云宗扩展 v0.9.4`;
  const versionMenuLabel = t('releasegovernance.moreForVersion', { version: '0.9.4' });

  it('names the work by its title and its publisher, linked to the publisher', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    expect(screen.getByRole('heading', { level: 1, name: '青云宗扩展' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '清风' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${publisherId}`);
    expect(screen.getByText('@qingfeng')).toBeInTheDocument();
  });

  it('shows the package local name with the full ID available to copy', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    const chip = screen.getByTitle(modPackageId);
    expect(within(chip).getByText(t('releasegovernance.packageId'))).toBeInTheDocument();
    expect(within(chip).getByText('azure_cloud_sect')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('packagegovernance.copyPackageId') })).toBeInTheDocument();
  });

  it('offers the public page and unlisting', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    expect(screen.getByRole('link', { name: t('packagegovernance.openInPublicDirectory') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: unlistLabel })).toBeEnabled();
  });

  it('shows the latest version and the published version count', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    expect(fact(t('releasegovernance.latestVersion'))).toHaveTextContent('v0.9.4');
    expect(fact(tShared('releasegovernance.publishedVersions'))).toHaveTextContent('2');
  });

  it('marks the Versions tab current and links the Wiki entries tab, each with its count', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    const tabs = within(screen.getByRole('navigation', { name: '青云宗扩展' }));
    expect(tabs.getByRole('link', { name: `${tShared('packagegovernance.versions')} 2` }))
      .toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: `${t('packagegovernance.wikiEntries')} 23` }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}/wiki`);
  });

  it('lists each version with the latest one marked', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    const [, latest, older] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(latest!).getByText(t('releasegovernance.latest'))).toBeInTheDocument();
    expect(within(older!).queryByText(t('releasegovernance.latest'))).toBeNull();
    expect(within(screen.getByRole('list', { name: tShared('packagegovernance.versions') })).getAllByRole('listitem'))
      .toHaveLength(2);
  });

  it('offers withdrawing each version and its menu', () => {
    render(<ReleaseGovernance releases={modReleases} />);

    const [, latest] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(latest!).getByRole('button', { name: withdrawLabel })).toBeEnabled();
    expect(within(latest!).getByRole('button', { name: versionMenuLabel })).toBeEnabled();
  });

  it('pauses every action while the page data is stale', () => {
    render(<ReleaseGovernance actionsDisabled releases={modReleases} />);

    expect(screen.getByRole('button', { name: unlistLabel })).toBeDisabled();
    const table = within(screen.getByRole('table'));
    expect(table.getByRole('button', { name: withdrawLabel })).toBeDisabled();
    expect(table.getByRole('button', { name: versionMenuLabel })).toBeDisabled();
  });
});

/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import {
  workshopPackageGovernanceResponseCodec,
  type WorkshopPackageGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { messages } from '../work-messages';
import { PackagesData } from './PackagesData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const savedPendingSync = t('packagemoderationaction.statusRegisteredPublicDirectorySyncPending');
const savedReloadFailed = t('packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot');

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.azure_cloud_sect`;
const packages: WorkshopPackageGovernanceReadModelV1 = {
  items: [{
    packageRecordId,
    packageId,
    packageType: 'mod',
    title: '青云宗扩展',
    publisherDisplayName: '清风',
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  }],
  nextCursor: null,
};
const query = { search: '', packageType: 'all', deletion: 'all', cursor: null, limit: 50 } as const;

afterEach(() => vi.unstubAllGlobals());

/** The list read answers from `listResponses` in turn; the unlisting commits. */
function stubServer(listResponses: readonly (() => Response)[]) {
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), window.location.origin);
    if (url.pathname === '/workshop/api/admin/navigation') {
      return Response.json({ schemaVersion: 1, data: {
        access: 'reviewer', destinations: ['review', 'packages', 'wiki'],
        counts: { pendingReviews: 0, stalledCleanup: null, failedWikiRuns: 0 },
      } });
    }
    if (init?.method === 'DELETE') {
      const command = JSON.parse(String(init.body)) as { data: { mutationId: string } };
      const updatedAt = '2026-07-21T00:00:00.000Z';
      return Response.json({
        schemaVersion: 1,
        data: {
          sourceCommandSchemaVersion: 1,
          mutationId: command.data.mutationId,
          changed: true,
          state: {
            packageRecordId,
            packageId,
            availability: 'withdrawn',
            availabilityRevision: 9,
            availabilityUpdatedAt: updatedAt,
            deletedAt: updatedAt,
            updatedAt,
          },
        },
      });
    }
    expect(url.pathname).toBe('/workshop/api/admin/packages');
    const respond = listResponses[Math.min(reads, listResponses.length - 1)]!;
    reads += 1;
    return respond();
  }));
}

const listed = () => Response.json(workshopPackageGovernanceResponseCodec.encode(packages));
const unavailable = () => Response.json(
  { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'unavailable' } },
  { status: 503 },
);

async function unlist() {
  render(<WorkshopDataProvider scopeKey="admin-session"><PackagesData query={query} /></WorkshopDataProvider>);
  const table = await screen.findByRole('table');
  fireEvent.pointerDown(within(table).getByRole('button', { name: t('packagegovernance.moreFor', { title: '青云宗扩展' }) }), {
    button: 0,
    ctrlKey: false,
  });
  await flushPendingUpdates();
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: t('packagegovernance.unlist') }));
  await flushPendingUpdates();
  fireEvent.change(screen.getByRole('textbox', { name: t('packagemoderationaction.unlistingReason') }), {
    target: { value: 'Policy violation' },
  });
  fireEvent.click(screen.getByRole('button', { name: `${t('packagemoderationaction.confirmUnlisting')} 青云宗扩展` }));
}

describe('PackagesData after an unlisting commits', () => {
  it('says the change was saved but the list could not reload when the reload fails', async () => {
    stubServer([listed, unavailable]);

    await unlist();

    expect(await screen.findByText(savedReloadFailed)).toBeInTheDocument();
    expect(screen.queryByText(savedPendingSync)).not.toBeInTheDocument();
  });

  it('confirms the change once the list reloaded', async () => {
    stubServer([listed, listed]);

    await unlist();

    expect(await screen.findByText(savedPendingSync)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(savedReloadFailed)).not.toBeInTheDocument());
  });
});

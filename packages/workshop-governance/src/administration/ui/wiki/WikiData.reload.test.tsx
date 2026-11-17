/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import type {
  WikiEntryEditorView,
  WikiPackageEntriesView,
} from '@daoyuan/workshop-governance/administration/domain';

import { messages as administrationMessages } from '../messages';
import { messages } from './messages';
import { PackageWikiEntriesData } from './PackageWikiEntriesData';
import { WikiEntryEditorData } from './WikiEntryEditorData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAdministration = (key: keyof typeof administrationMessages.en) =>
  translate(administrationMessages, 'en', key);
const title = '青云宗扩展';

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
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39502';
const entryId = '019b1022-8a8e-7a86-96e8-3d458ac39503';
const revisionId = '019b1022-8a8e-7a86-96e8-3d458ac39504';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

const entries: WikiPackageEntriesView = {
  package: {
    packageRecordId,
    packageId,
    packageType: 'mod',
    title,
    publisher: { publisherId, displayName: '清风', username: 'qingfeng' },
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    wikiEntryCount: 1,
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
    unlistedBy: null,
  },
  release: { releaseId, version: '0.9.4', displayName: '青云宗扩展' },
  entries: [{ entryId, kind: 'lore', name: '青云宗', head: null }],
};

const editor: WikiEntryEditorView = {
  entryId,
  packageRecordId,
  packageId,
  packageWithdrawn: false,
  kind: 'lore',
  latestRelease: { releaseId, version: '0.9.4', displayName: '青云宗扩展', containsEntry: true },
  head: null,
  source: { version: '0.9.4', name: '青云宗', keys: ['青云宗'], text: 'Source text' },
  public: false,
  published: 'absent',
  history: [],
};

const unavailable = () => Response.json(
  { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'unavailable' } },
  { status: 503 },
);

afterEach(() => vi.unstubAllGlobals());

/** Reads answer from `reads` in turn; commands commit. */
function stubServer(read: unknown, reads: readonly ('ok' | 'down')[]) {
  let count = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), window.location.origin);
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
    if (init?.method === 'POST') {
      expect(url.pathname).toBe(`/workshop/api/admin/wiki/entries/${entryId}/revisions`);
      return Response.json({ schemaVersion: 1, data: { revisionId, publication: 'started' } });
    }
    const outcome = reads[Math.min(count, reads.length - 1)];
    count += 1;
    return outcome === 'ok' ? Response.json({ schemaVersion: 1, data: read }) : unavailable();
  }));
}

describe('Wiki pages after a command commits', () => {
  it('says the work was unlisted but the Wiki entries could not reload', async () => {
    stubServer(entries, ['ok', 'down']);
    render(
      <WorkshopDataProvider scopeKey="admin-session">
        <PackageWikiEntriesData packageRecordId={packageRecordId} query={{ search: '', kind: 'all', show: 'all' }} />
      </WorkshopDataProvider>,
    );

    fireEvent.click(await screen.findByRole('button', {
      name: `${tAdministration('packagemoderationaction.unlist')} ${title}`,
    }));
    await flushPendingUpdates();
    fireEvent.change(screen.getByRole('textbox', { name: tAdministration('packagemoderationaction.unlistingReason') }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: `${tAdministration('packagemoderationaction.confirmUnlisting')} ${title}`,
    }));

    expect(await screen.findByText(
      tAdministration('packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot'),
    )).toBeInTheDocument();
    expect(screen.queryByText(tAdministration('packagemoderationaction.statusRegisteredPublicDirectorySyncPending')))
      .not.toBeInTheDocument();
  });

  it('says the entry was saved but could not reload', async () => {
    stubServer(editor, ['ok', 'down']);
    render(
      <WorkshopDataProvider scopeKey="admin-session">
        <WikiEntryEditorData entryId={entryId} />
      </WorkshopDataProvider>,
    );

    fireEvent.change(await screen.findByRole('textbox', { name: t('form.category') }), { target: { value: 'factions' } });
    fireEvent.click(screen.getByRole('button', { name: t('form.save') }));

    expect(await screen.findByText(t('notice.savedReloadFailed'))).toBeInTheDocument();
    expect(screen.queryByText(t('notice.saved'))).not.toBeInTheDocument();
    // The revision was saved, so the page never says it wasn't.
    expect(screen.queryByText(t('notice.failed'))).not.toBeInTheDocument();
  });
});

/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPublicationCleanupListResponseCodec,
  workshopScriptReviewReportCleanupListResponseCodec,
  workshopUploadCleanupListResponseCodec,
} from '@daoyuan/workshop-governance/administration/domain';

import { messages as administrationMessages } from '../messages';
import { CleanupData } from './CleanupData';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAdministration = (key: keyof typeof administrationMessages.en) =>
  translate(administrationMessages, 'en', key);
const tShell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) =>
  translate(workshopShellMessages, 'en', key, parameters);

const mocks = vi.hoisted(() => ({
  auth: { status: 'unauthenticated' as 'authenticated' | 'unauthenticated' },
  loadSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    facade: { loadSession: mocks.loadSession },
    snapshot: { status: mocks.auth.status },
  }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: () => <button type="button">Sign in</button>,
}));

const queries = {
  uploads: { cursor: null, limit: 50 },
  privateObjects: { cursor: null, limit: 50 },
  publications: { cursor: null, limit: 50 },
  scriptReviewReports: { cursor: null, limit: 50 },
} as const;

const empty = { items: [], nextCursor: null };

/** Each lane's read, its clear answer and the title its section carries. */
const lanes = {
  uploads: {
    path: '/workshop/api/admin/uploads',
    clear: () => Response.json(workshopUploadCleanupListResponseCodec.encode(empty)),
    title: tAdministration('uploadcleanupsection.expiredUploadCleanup'),
  },
  privateObjects: {
    path: '/workshop/api/admin/private-objects',
    clear: () => Response.json(workshopPrivateObjectCleanupListResponseCodec.encode(empty)),
    title: tAdministration('privateobjectcleanupsection.privateAssetReclamation'),
  },
  publications: {
    path: '/workshop/api/admin/publication-cleanups',
    clear: () => Response.json(workshopPublicationCleanupListResponseCodec.encode(empty)),
    title: tAdministration('publicationcleanupsection.publicationAssetCleanup'),
  },
  scriptReviewReports: {
    path: '/workshop/api/admin/script-review-report-cleanups',
    clear: () => Response.json(workshopScriptReviewReportCleanupListResponseCodec.encode(empty)),
    title: tAdministration('scriptreviewreportcleanupsection.scriptAnalysisReportCleanup'),
  },
} as const;
type Lane = keyof typeof lanes;
const laneNames = Object.keys(lanes) as Lane[];

const failure = (status: number, code: string) => () => Response.json(
  { schemaVersion: 1, data: { code, message: 'server detail' } },
  { status },
);
const signedOut = failure(401, 'UNAUTHENTICATED');
const unavailable = failure(503, 'SERVICE_UNAVAILABLE');

/** Answers every lane read, by default with a clear lane; records each read's pathname. */
function stubServer(responses: Partial<Record<Lane, () => Response>> = {}) {
  const reads: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input), window.location.origin);
    const lane = laneNames.find((name) => lanes[name].path === pathname);
    expect(lane).toBeDefined();
    reads.push(pathname);
    return (responses[lane!] ?? lanes[lane!].clear)();
  }));
  return reads;
}

function renderCleanup() {
  return render(
    <WorkshopDataProvider scopeKey="admin-session">
      <CleanupData queries={queries} />
    </WorkshopDataProvider>,
  );
}

beforeEach(() => {
  mocks.auth.status = 'unauthenticated';
  mocks.loadSession.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CleanupData access failures', () => {
  it('shows one sign-in failure when every lane loses access', async () => {
    stubServer(Object.fromEntries(laneNames.map((lane) => [lane, signedOut])));
    renderCleanup();

    expect(await screen.findAllByRole('heading', { name: tShell('failurestate.signInToManageTheWorkshop') }))
      .toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
    expect(screen.queryByRole('region', { name: lanes.uploads.title })).not.toBeInTheDocument();
  });

  it('reconciles the session once and reloads every lane', async () => {
    mocks.auth.status = 'authenticated';
    mocks.loadSession.mockResolvedValue({ kind: 'authenticated' });
    const reads = stubServer({ uploads: signedOut, privateObjects: signedOut });
    renderCleanup();

    expect(await screen.findAllByRole('heading', {
      name: tShell('workshopauthenticationfailure.signInStateIsOutOfSync'),
    })).toHaveLength(1);
    expect(mocks.loadSession).toHaveBeenCalledTimes(1);
    // Every lane is read again after the session check, not only the lanes that failed.
    await waitFor(() => {
      for (const lane of laneNames) {
        expect(reads.filter((path) => path === lanes[lane].path)).toHaveLength(2);
      }
    });
  });

  it('keeps an ordinary lane failure beside the lanes that loaded', async () => {
    stubServer({ uploads: unavailable });
    renderCleanup();

    expect(await screen.findByRole('heading', {
      name: tShell('failurestate.couldNotLoad', { page: t('administrationcleanupdata.cleanupIssues') }),
    })).toBeInTheDocument();
    for (const lane of ['privateObjects', 'publications', 'scriptReviewReports'] as const) {
      expect(await screen.findByRole('region', { name: lanes[lane].title })).toBeInTheDocument();
    }
  });
});

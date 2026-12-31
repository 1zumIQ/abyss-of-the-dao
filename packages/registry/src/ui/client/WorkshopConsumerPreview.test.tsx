/** @vitest-environment jsdom */
import { act, render, screen, waitFor } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserConsumerAuthorization } from '@daoyuan/auth/browser';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { registryMessages } from '@daoyuan/registry/messages';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';
import { InlineEntryPreview, WorkshopConsumerPreview } from './WorkshopConsumerPreview';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

type ConsumerRequest = Readonly<{ policyId: string; url: string; init?: RequestInit }>;

/**
 * The browser auth session is the boundary: the consumer request it signs, and the snapshot of grants it holds.
 * `fetchConsumer` answers from a queue of replies and records each request it was asked to make.
 */
const auth = vi.hoisted(() => {
  const state = {
    snapshot: {
      sessionRevision: 0,
      session: null,
      consumerAuthorizations: [] as BrowserConsumerAuthorization[],
      flow: { generation: 0, phase: 'idle' as const },
    },
    requests: [] as ConsumerRequest[],
    replies: [] as Array<Response | Promise<Response>>,
  };
  const facade = {
    fetchConsumer: async (policyId: string, url: string | URL, init?: RequestInit) => {
      state.requests.push({ policyId, url: String(url), init });
      return state.replies.shift() ?? new Response(null, { status: 503 });
    },
    getSnapshot: () => state.snapshot,
    subscribeLoginResults: () => () => undefined,
    cancelLogin: () => undefined,
  };
  return { state, facade };
});
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth')>(),
  WorkshopBrowserAuthProvider: ({ children }: { children: ReactNode }) => children,
  useWorkshopBrowserAuth: () => ({ snapshot: auth.state.snapshot, facade: auth.facade }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const entry = { packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId: workshopModalTestIds.entryId };
const DISPLAY_NAME = createWorkshopModalTestDocument().displayName;
const GRANT = { consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, expiresAt: '2099-01-01T00:00:00Z' };

function asset(packageId = entry.packageId) {
  return workshopModalAssetCodecV4.encode({ type: 'workshop', ...entry, packageId, entryType: 'character', document: createWorkshopModalTestDocument() });
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function reply(...responses: Array<Response | Promise<Response>>) { auth.state.replies.push(...responses); }
function setSnapshot(next: Partial<typeof auth.state.snapshot>) { auth.state.snapshot = { ...auth.state.snapshot, ...next }; }

const entryHeading = () => screen.queryByRole('heading', { name: DISPLAY_NAME });
const signIn = () => screen.findByRole('button', { name: t('sign_in_with_discord') });

beforeEach(() => {
  auth.state.requests = [];
  auth.state.replies = [];
  auth.state.snapshot = { sessionRevision: 0, session: null, consumerAuthorizations: [], flow: { generation: 0, phase: 'idle' } };
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('consumer preview login and request lifecycle', () => {
  it('reads the entry through the download consumer grant, uncached', async () => {
    reply(Response.json(asset()));

    render(<WorkshopConsumerPreview entry={entry} />);

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByRole('heading', { name: DISPLAY_NAME })).toBeVisible();
    expect(auth.state.requests).toEqual([expect.objectContaining({
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      url: expect.stringMatching(/\/entries\/entry_.*\/preview$/u),
      init: expect.objectContaining({ cache: 'no-store' }),
    })]);
  });

  it('offers the shared Discord sign-in after an anonymous response', async () => {
    reply(new Response(null, { status: 401 }));

    render(<WorkshopConsumerPreview entry={entry} />);

    expect(await signIn()).toBeVisible();
    expect(screen.getByRole('heading', { name: t('sign_in_to_continue_previewing') })).toBeVisible();
  });

  it('shows the entry once a grant arrives after sign-in', async () => {
    reply(new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    await signIn();

    reply(Response.json(asset()));
    setSnapshot({ consumerAuthorizations: [{ ...GRANT, authorizationId: 'new-grant' }] });
    view.rerender(<WorkshopConsumerPreview entry={entry} />);

    expect(await screen.findByRole('heading', { name: DISPLAY_NAME })).toBeVisible();
  });

  it('clears an old account projection on session change and ignores its late response', async () => {
    const old = deferred<Response>();
    reply(old.promise, new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);

    setSnapshot({ sessionRevision: 1 });
    view.rerender(<WorkshopConsumerPreview entry={entry} />);
    expect(await signIn()).toBeVisible();
    await act(async () => old.resolve(Response.json(asset())));

    expect(entryHeading()).not.toBeInTheDocument();
  });

  it('discards an old consumer response when another frame replaces the grant without a Cookie revision', async () => {
    const old = deferred<Response>();
    setSnapshot({ consumerAuthorizations: [{ ...GRANT, authorizationId: 'old-grant' }] });
    reply(old.promise, new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);

    setSnapshot({ consumerAuthorizations: [] });
    view.rerender(<WorkshopConsumerPreview entry={entry} />);
    expect(await signIn()).toBeVisible();
    await act(async () => old.resolve(Response.json(asset())));

    expect(entryHeading()).not.toBeInTheDocument();
  });

  it('drops inline content on logout and waits for a new consumer grant before restoring it', async () => {
    const documentSha256 = 'a'.repeat(64);
    const work = { ...entry, name: DISPLAY_NAME, cover: null };
    const inline = { work, documentSha256, onClose: vi.fn() };
    const preview = () => <InlineEntryPreview entry={entry} privatePreview inline={inline} />;
    const giveEntry = () => Response.json(workshopModalAssetCodecV4.encode({
      ...asset().data, source: { name: work.name, cover: null, documentSha256 },
    }));
    const late = deferred<Response>();
    reply(giveEntry(), late.promise, new Response(null, { status: 401 }), giveEntry());
    const view = render(preview());
    expect(await screen.findByRole('heading', { name: DISPLAY_NAME })).toBeVisible();

    setSnapshot({ sessionRevision: 1 });
    view.rerender(preview());
    expect(entryHeading()).toBeNull();
    await waitFor(() => expect(auth.state.requests).toHaveLength(2));
    setSnapshot({ sessionRevision: 2 });
    view.rerender(preview());
    expect(await signIn()).toBeVisible();
    await act(async () => late.resolve(giveEntry()));
    expect(entryHeading()).toBeNull();

    setSnapshot({ consumerAuthorizations: [{ ...GRANT, authorizationId: 'replacement' }] });
    view.rerender(preview());
    expect(await screen.findByRole('heading', { name: DISPLAY_NAME })).toBeVisible();
    expect(auth.state.requests.every(({ init }) => init?.cache === 'no-store')).toBe(true);
  });

  it('does not render a valid envelope for a different requested identity', async () => {
    reply(Response.json(asset('dlc:daoyuan.other')));

    render(<WorkshopConsumerPreview entry={entry} />);

    expect(await screen.findByRole('button', { name: t('try_again') })).toBeVisible();
    expect(entryHeading()).not.toBeInTheDocument();
  });

  it('does not start a sign-in loop for a forbidden preview', async () => {
    reply(new Response(null, { status: 403 }));
    render(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('heading', { name: t('this_account_has_no_access') })).toBeVisible();
    expect(screen.queryByRole('button', { name: t('sign_in_with_discord') })).not.toBeInTheDocument();
  });

  it('offers the server failure ID of a failed read beside its retry', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    reply(new Response(null, { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId } }));

    render(<WorkshopConsumerPreview entry={entry} />);

    expect(await screen.findByRole('button', { name: t('try_again') })).toBeVisible();
    expect(await screen.findByText(new RegExp(failureId, 'u'))).toHaveTextContent('read_entry_preview');
  });

  it('hides the prior entry immediately when the requested route changes', async () => {
    reply(Response.json(asset()));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('heading', { name: DISPLAY_NAME })).toBeVisible();
    const pending = deferred<Response>();
    reply(pending.promise);

    view.rerender(<WorkshopConsumerPreview entry={{ ...entry, packageId: 'dlc:daoyuan.other' }} />);

    expect(entryHeading()).not.toBeInTheDocument();
  });

  it('reports content unavailable when the new route is missing', async () => {
    reply(Response.json(asset()), new Response(null, { status: 404 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    await screen.findByRole('heading', { name: DISPLAY_NAME });

    view.rerender(<WorkshopConsumerPreview entry={{ ...entry, packageId: 'dlc:daoyuan.other' }} />);

    expect(await screen.findByRole('heading', { name: t('content_unavailable') })).toBeVisible();
  });

  it('cancels an in-flight content read when the iframe unmounts', async () => {
    const pending = deferred<Response>();
    reply(pending.promise);
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    await waitFor(() => expect(auth.state.requests).toHaveLength(1));

    view.unmount();

    expect(auth.state.requests[0]?.init?.signal?.aborted).toBe(true);
    await act(async () => pending.resolve(Response.json(asset())));
  });

  it('cancels the request when the iframe unmounts while the body is still being read', async () => {
    const bodyRead = deferred<void>();
    // Headers arrived; the JSON body never finishes.
    reply(new Response(new ReadableStream({ pull: () => { bodyRead.resolve(); return new Promise(() => undefined); } }, { highWaterMark: 0 })));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    await act(async () => bodyRead.promise);
    expect(auth.state.requests[0]?.init?.signal?.aborted).toBe(false);

    view.unmount();

    expect(auth.state.requests[0]?.init?.signal?.aborted).toBe(true);
  });
});

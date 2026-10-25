/** @vitest-environment jsdom */
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserConsumerAuthorization } from '@daoyuan/auth/browser';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';
import { WorkshopConsumerPreview } from './WorkshopConsumerPreview';

const auth = vi.hoisted(() => ({
  snapshot: { sessionRevision: 0, consumerAuthorizations: [] as BrowserConsumerAuthorization[] },
  fetchConsumer: vi.fn(),
}));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  WorkshopBrowserAuthProvider: ({ children }: { children: ReactNode }) => children,
  useWorkshopBrowserAuth: () => ({ snapshot: auth.snapshot, facade }),
}));
const facade = {
  fetchConsumer: auth.fetchConsumer,
};
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({ LoginAction: ({ children }: { children: ReactNode }) => <button>{children}</button> }));
vi.mock('@daoyuan/content/embed/ui/modal-bridge', () => ({ EmbedModalBridge: ({ children }: { children: ReactNode }) => children }));
vi.mock('./WorkshopModalContent', () => ({ WorkshopModalContent: ({ asset }: { asset: { data: { document: { displayName: string } } } }) => <h1>{asset.data.document.displayName}</h1> }));
vi.mock('@daoyuan/content/embed/ui/status', () => ({ EmbedStatus: ({ title, action }: { title: string; action?: ReactNode }) => <><h1>{title}</h1>{action}</> }));
const entry = { packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId: workshopModalTestIds.entryId };
function asset(packageId = entry.packageId) {
  return workshopModalAssetCodecV4.encode({ type: 'workshop', ...entry, packageId, entryType: 'character', document: createWorkshopModalTestDocument() });
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

beforeEach(() => { auth.fetchConsumer.mockReset(); auth.snapshot = { sessionRevision: 0, consumerAuthorizations: [] }; });
afterEach(() => { vi.unstubAllGlobals(); });

describe('consumer preview login and request lifecycle', () => {
  it('renders a published public entry with no consumer grant or credentials', async () => {
    const fetcher = vi.fn(async () => Response.json(asset()));
    vi.stubGlobal('fetch', fetcher);
    render(<WorkshopConsumerPreview entry={entry} publicPreview />);
    expect(await screen.findByRole('heading', { name: '云海访客' })).toBeVisible();
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/preview'), expect.objectContaining({ credentials: 'omit', cache: 'default' }));
    expect(auth.fetchConsumer).not.toHaveBeenCalled();
  });
  it('uses the shared consumer request and the same login action after an anonymous response', async () => {
    auth.fetchConsumer.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('button', { name: "Sign in with Discord" })).toBeVisible();
    expect(auth.fetchConsumer).toHaveBeenCalledWith(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      expect.stringMatching(/\/entries\/entry_.*\/preview$/u), expect.objectContaining({ cache: 'no-store' }));
    auth.fetchConsumer.mockResolvedValueOnce(Response.json(asset()));
    auth.snapshot = { ...auth.snapshot, consumerAuthorizations: [{ consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, authorizationId: 'new-grant', expiresAt: '2099-01-01T00:00:00Z' }] };
    view.rerender(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('heading', { name: '云海访客' })).toBeVisible();
  });
  it('clears an old account projection on session change and ignores its late response', async () => {
    const old = deferred<Response>();
    auth.fetchConsumer.mockReturnValueOnce(old.promise).mockResolvedValueOnce(new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    auth.snapshot = { sessionRevision: 1, consumerAuthorizations: [] };
    view.rerender(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('button', { name: "Sign in with Discord" })).toBeVisible();
    await act(async () => old.resolve(Response.json(asset())));
    expect(screen.queryByRole('heading', { name: '云海访客' })).not.toBeInTheDocument();
  });
  it('discards an old consumer response when another frame replaces the grant without a Cookie revision', async () => {
    const old = deferred<Response>();
    auth.snapshot.consumerAuthorizations = [{ consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, authorizationId: 'old-grant', expiresAt: '2099-01-01T00:00:00Z' }];
    auth.fetchConsumer.mockReturnValueOnce(old.promise).mockResolvedValueOnce(new Response(null, { status: 401 }));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    auth.snapshot = { ...auth.snapshot, consumerAuthorizations: [] };
    view.rerender(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('button', { name: "Sign in with Discord" })).toBeVisible();
    await act(async () => old.resolve(Response.json(asset())));
    expect(screen.queryByRole('heading', { name: '云海访客' })).not.toBeInTheDocument();
  });
  it('does not render a valid envelope for a different requested identity', async () => {
    auth.fetchConsumer.mockResolvedValueOnce(Response.json(asset('dlc:daoyuan.other')));
    render(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('button', { name: "Try again" })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '云海访客' })).not.toBeInTheDocument();
  });
  it('hides the prior entry immediately when the requested route changes', async () => {
    auth.fetchConsumer.mockResolvedValueOnce(Response.json(asset()));
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    expect(await screen.findByRole('heading', { name: '云海访客' })).toBeVisible();
    const pending = deferred<Response>();
    auth.fetchConsumer.mockReturnValueOnce(pending.promise);
    view.rerender(<WorkshopConsumerPreview entry={{ ...entry, packageId: 'dlc:daoyuan.other' }} />);
    expect(screen.queryByRole('heading', { name: '云海访客' })).not.toBeInTheDocument();
    await act(async () => pending.resolve(new Response(null, { status: 404 })));
    expect(await screen.findByRole('heading', { name: "Content unavailable" })).toBeVisible();
  });
  it('aborts an in-flight content read when the iframe unmounts', async () => {
    const pending = deferred<Response>();
    auth.fetchConsumer.mockReturnValueOnce(pending.promise);
    const view = render(<WorkshopConsumerPreview entry={entry} />);
    await waitFor(() => expect(auth.fetchConsumer).toHaveBeenCalledOnce());
    const signal = auth.fetchConsumer.mock.calls[0]![2].signal as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(Response.json(asset())));
  });
});

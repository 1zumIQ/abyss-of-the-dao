/** @vitest-environment jsdom */

import { DAOYUAN_WIKI_LEGAL_VERSION, encodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  useWorkshopBrowserAuth,
  WorkshopBrowserAuthProvider,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import WorkshopPrivateLayout from './layout';

const incoming = vi.hoisted(() => ({ headers: vi.fn<() => Promise<Headers>>() }));

vi.mock('next/headers', () => ({ headers: incoming.headers }));

const cacheIdentities: Map<unknown, unknown>[] = [];

function PrivateRouteProbe({ route }: Readonly<{ route: string }>) {
  const { cache } = useSWRConfig();
  useEffect(() => {
    cacheIdentities.push(cache as Map<unknown, unknown>);
  }, [cache]);
  return <span>{route}</span>;
}

function PrivateReadProbe({ read }: Readonly<{ read: () => Promise<string> }>) {
  const { data } = useSWR(['private-data'], read);
  const { snapshot } = useWorkshopBrowserAuth();
  return (
    <>
      <output aria-label="Private data">{data ?? 'loading'}</output>
      <output aria-label="Session">{snapshot.status}</output>
    </>
  );
}

/** One server render of the layout around `children`, inside the site's auth provider. */
async function privatePage(children: ReactNode) {
  const layout = await WorkshopPrivateLayout({ children });
  return <WorkshopBrowserAuthProvider>{layout}</WorkshopBrowserAuthProvider>;
}

describe('WorkshopPrivateLayout', () => {
  beforeEach(() => {
    cacheIdentities.length = 0;
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 7).toString('base64'));
    incoming.headers.mockReset().mockResolvedValue(new Headers());
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps one SWR cache across private child navigation', async () => {
    const view = render(await privatePage(<PrivateRouteProbe route="dashboard" />));
    const dashboardCache = cacheIdentities.at(-1);

    view.rerender(await privatePage(<PrivateRouteProbe route="review" />));
    view.rerender(await privatePage(<PrivateRouteProbe route="drafts" />));

    expect(screen.getByText('drafts')).toBeInTheDocument();
    expect(cacheIdentities).toEqual([dashboardCache]);
  });

  it('keeps the first private read when the browser confirms the session of the cookie', async () => {
    const config = readAuthSessionRuntimeConfig(process.env);
    const { session, token } = await createDiscordSessionToken({
      id: '123456789012345678', username: 'snow', displayName: 'Snow', avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION, new Date());
    incoming.headers.mockResolvedValue(new Headers({ Cookie: `${config.primaryCookieName}=${token}` }));
    let confirm: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { confirm = resolve; }));
    const read = vi.fn(async () => 'private');
    render(await privatePage(<PrivateReadProbe read={read} />));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Private data' }))
      .toHaveTextContent('private'));

    act(() => confirm(Response.json(encodeAuthSessionResponse({
      authenticated: true,
      profile: { username: 'snow', displayName: 'Snow', avatarUrl: null },
      sessionKey: session.sessionKey,
      expiresAt: new Date(session.expiresAt * 1_000).toISOString(),
    }))));

    await waitFor(() => expect(screen.getByRole('status', { name: 'Session' }))
      .toHaveTextContent('authenticated'));
    expect(read).toHaveBeenCalledOnce();
  });

  it('answers 404 for a disabled zone before it needs an identity configuration', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', undefined);

    await expect(WorkshopPrivateLayout({ children: null })).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    });
  });
});

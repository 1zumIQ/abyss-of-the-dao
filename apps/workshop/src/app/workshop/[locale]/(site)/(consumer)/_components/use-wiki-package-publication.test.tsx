/** @vitest-environment jsdom */

import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { Fragment, type ReactNode } from 'react';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { translate } from '@daoyuan/i18n/core';

import { messages } from '@/app/workshop/_lib/application-messages';
import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
  type WikiPackagePublication,
} from '@daoyuan/domain/wiki-package-publication';
import { PackageWikiLink } from './PackageWikiLink';
import { useWikiEntryEmbed } from './use-wiki-package-publication';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.wiki_pack`;
const publicationPath = wikiPackagePublicationApiPath(packageId);
const linkName = translate(messages, 'en', 'packagewikilink.viewInWiki');
const character = '0198c0de-0000-7000-8000-000000000001';
const lore = '0198c0de-0000-7000-8000-000000000002';
const release: WikiPackagePublication = {
  packageId, published: true,
  entries: [
    { entryId: character, kind: 'character', version: '1.2.0', contentVersions: ['1.2.0', '1.3.0'] },
    { entryId: lore, kind: 'lore', version: '1.1.0', contentVersions: ['1.1.0'] },
  ],
};

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>;
}

function published(value: WikiPackagePublication = release) {
  return Response.json(wikiPackagePublicationCodec.encode(value));
}

function serveWiki(publication: Response | Promise<Response>, visibility = 204) {
  const request = vi.fn(async (path: RequestInfo | URL, init?: RequestInit) => {
    if (path === WORKSHOP_WIKI_VISIBILITY_PATH && init?.method === 'HEAD') return new Response(null, { status: visibility });
    if (path === publicationPath) return publication;
    throw new Error(`Unexpected Wiki request ${String(path)}`);
  });
  vi.stubGlobal('fetch', request);
  return request;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PackageWikiLink', () => {
  it('reveals the package link only after its publication is known', async () => {
    let finish!: (response: Response) => void;
    const request = serveWiki(new Promise<Response>((resolve) => { finish = resolve; }));
    render(<PackageWikiLink packageId={packageId} />, { wrapper });
    await waitFor(() => expect(request).toHaveBeenCalledWith(publicationPath,
      expect.objectContaining({ cache: 'default', credentials: 'omit' })));
    expect(screen.queryByRole('link')).toBeNull();

    await act(async () => { finish(published()); });
    expect(await screen.findByRole('link', { name: linkName }))
      .toHaveAttribute('href', `/vws/characters?package=${encodeURIComponent(packageId)}`);
  });

  it.each([
    ['an unpublished package', () => published({ ...release, published: false, entries: [] })],
    ['another package', () => published({ ...release, packageId: 'dlc:daoyuan.other' })],
    ['an invalid publication', () => Response.json({ schemaVersion: 1, data: { packageId, published: true } })],
    ['a failed read', () => new Response(null, { status: 503 })],
  ])('hides the link for %s', async (_case, answer) => {
    const request = serveWiki(answer());
    await act(async () => { render(<PackageWikiLink packageId={packageId} />, { wrapper }); });
    expect(request).toHaveBeenCalledWith(publicationPath, expect.anything());
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('hides the link and skips the package read when Wiki browsing is closed', async () => {
    const request = serveWiki(published(), 404);
    await act(async () => { render(<PackageWikiLink packageId={packageId} />, { wrapper }); });
    expect(request.mock.calls.map(([path]) => path)).toEqual([WORKSHOP_WIKI_VISIBILITY_PATH]);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('neither asks nor links while hydrating the stored page inside Tavern', async () => {
    vi.stubGlobal('parent', {});
    const request = serveWiki(published());
    // The stored page starts with no link. Its layout assumes a top-level window until hydration.
    await act(async () => { render(<PackageWikiLink packageId={packageId} />, { wrapper, hydrate: true }); });
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('Wiki reads of an open package page', () => {
  const readsOf = (request: ReturnType<typeof serveWiki>, path: string) => (
    request.mock.calls.filter(([requested]) => requested === path).length
  );

  it('asks again neither on focus nor for the next page within a minute', async () => {
    const request = serveWiki(published());
    const cache = new Map();
    // A neighbouring read under SWR's own policy shows when a focus or a mount has been acted on.
    const neighbour = vi.fn(async () => 'read');
    const Neighbour = () => { useSWR('neighbour', neighbour); return null; };
    const page = (route: string) => (
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, focusThrottleInterval: -1 }}>
        <Fragment key={route}>
          <PackageWikiLink packageId={packageId} />
          <Neighbour />
        </Fragment>
      </SWRConfig>
    );
    const view = render(page('first'));
    await screen.findByRole('link', { name: linkName });

    fireEvent.focus(window);
    await waitFor(() => expect(neighbour).toHaveBeenCalledTimes(2));
    expect(request).toHaveBeenCalledTimes(2);

    view.rerender(page('second'));
    await waitFor(() => expect(neighbour).toHaveBeenCalledTimes(3));
    expect(readsOf(request, WORKSHOP_WIKI_VISIBILITY_PATH)).toBe(1);
  });

  it('retries a failing publication read twice, then stops', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const clock = makeTestRunner();
    const request = serveWiki(new Response(null, { status: 503 }));
    render(
      <EffectRunnerProvider runner={clock.runner}><PackageWikiLink packageId={packageId} /></EffectRunnerProvider>,
      { wrapper },
    );
    await waitFor(() => expect(readsOf(request, publicationPath)).toBe(1));

    for (const reads of [2, 3]) {
      const wait = await clock.nextWakeUp();
      await act(() => clock.advance(wait));
      await waitFor(() => expect(readsOf(request, publicationPath)).toBe(reads));
    }
    // Lets the last answer be handled, which is when a further retry would be scheduled.
    await act(() => clock.advance(0));
    await act(() => clock.advance(3_600_000));

    expect(readsOf(request, publicationPath)).toBe(3);
    expect(clock.pendingSleeps()).toBe(0);
    await clock.dispose();
  });
});

describe('release entry previews', () => {
  it.each([
    ['1.2.0', character, `/embed/vws/characters/${character}`, lore],
    ['1.1.0', lore, `/embed/vws/lore/${lore}`, character],
    ['1.3.0', character, `/embed/vws/characters/${character}`, lore],
  ])('embeds entries with matching content on release %s', async (version, included, href, changed) => {
    serveWiki(published());
    const { result } = renderHook(() => useWikiEntryEmbed(packageId, version), { wrapper });
    await waitFor(() => expect(result.current(`entry_${included}`, included === character ? 'character' : 'lore')).toBe(href));
    expect(result.current(`entry_${changed}`, changed === character ? 'character' : 'lore')).toBeNull();
  });

  it('reads an answer without content versions as naming its source release alone', async () => {
    // A shared v1 copy written before contentVersions.
    serveWiki(Response.json({ schemaVersion: 1, data: { packageId, published: true,
      entries: [{ entryId: character, kind: 'character', version: '1.2.0' }],
    } }));
    const { result, rerender } = renderHook((version: string) => useWikiEntryEmbed(packageId, version),
      { wrapper, initialProps: '1.2.0' });
    await waitFor(() => expect(result.current(`entry_${character}`, 'character')).toBe(`/embed/vws/characters/${character}`));
    expect(result.current('entry_0198c0de-0000-7000-8000-000000000009', 'character')).toBeNull();
    expect(result.current(`entry_${character}`, 'lore')).toBeNull();
    rerender('1.3.0');
    expect(result.current(`entry_${character}`, 'character')).toBeNull();
  });

  it.each([
    ['Wiki browsing closes', () => serveWiki(published(), 404)],
    ['publication can no longer be decoded', () => serveWiki(Response.json({ schemaVersion: 999, data: release }))],
  ])('restores the raw preview when %s', async (_case, makeUnavailable) => {
    serveWiki(published());
    const { result } = renderHook(() => ({
      resolve: useWikiEntryEmbed(packageId, '1.2.0'),
      revalidate: useSWRConfig().mutate,
    }), { wrapper });
    const id = `entry_${character}`;
    expect(result.current.resolve(id, 'character')).toBeUndefined();
    await waitFor(() => expect(result.current.resolve(id, 'character')).toBe(`/embed/vws/characters/${character}`));

    makeUnavailable();
    await act(async () => { await result.current.revalidate(() => true); });
    expect(result.current.resolve(id, 'character')).toBeNull();
  });
});

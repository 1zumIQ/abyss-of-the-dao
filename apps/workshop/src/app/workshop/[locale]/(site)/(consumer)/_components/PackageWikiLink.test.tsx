/** @vitest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
} from '@/app/workshop/_lib/wiki-package-publication';

import { PackageWikiLink } from './PackageWikiLink';

const fetch = vi.fn<typeof globalThis.fetch>();
const packageId = `mod:pub_v1_${'a'.repeat(32)}.wiki_pack`;

function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map(), shouldRetryOnError: false }}>
      {children}
    </SWRConfig>
  );
}

function answer(published: boolean, forPackageId = packageId) {
  return Response.json(wikiPackagePublicationCodec.encode({ packageId: forPackageId, published, entries: [] }));
}

describe('PackageWikiLink', () => {
  beforeEach(() => {
    fetch.mockReset();
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('links to the Wiki Workshop gallery narrowed to the package once the Wiki lists it', async () => {
    fetch.mockResolvedValue(answer(true));
    render(<PackageWikiLink packageId={packageId} />, { wrapper: Wrapper });

    const link = await screen.findByRole('link', { name: 'View in DaoYuan Wiki' });
    // A document link to the Wiki's path on this host, outside the Workshop router's `/workshop` prefix.
    expect(link).toHaveAttribute('href', `/characters/workshop?package=${encodeURIComponent(packageId)}`);
    expect(fetch).toHaveBeenCalledWith(
      wikiPackagePublicationApiPath(packageId),
      expect.objectContaining({ cache: 'default', credentials: 'omit' }),
    );
  });

  it('shows nothing while the answer is loading', () => {
    fetch.mockReturnValue(new Promise(() => undefined));
    const view = render(<PackageWikiLink packageId={packageId} />, { wrapper: Wrapper });

    expect(view.container).toBeEmptyDOMElement();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ['the Wiki does not list the package', () => answer(false)],
    ['the answer names another package', () => answer(true, 'dlc:daoyuan.other')],
    ['the answer has another shape', () => Response.json({ schemaVersion: 1, data: { packageId, published: true } })],
    ['the read fails', () => Response.json(
      { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' } },
      { status: 503 },
    )],
  ])('shows nothing when %s', async (_case, response) => {
    fetch.mockResolvedValue(response());
    const view = render(<PackageWikiLink packageId={packageId} />, { wrapper: Wrapper });

    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await flushPendingUpdates();
    expect(view.container).toBeEmptyDOMElement();
  });

  it('neither asks nor links inside the Tavern iframe', () => {
    vi.stubGlobal('parent', {});
    const view = render(<PackageWikiLink packageId={packageId} />, { wrapper: Wrapper });

    expect(view.container).toBeEmptyDOMElement();
    expect(fetch).not.toHaveBeenCalled();
  });
});

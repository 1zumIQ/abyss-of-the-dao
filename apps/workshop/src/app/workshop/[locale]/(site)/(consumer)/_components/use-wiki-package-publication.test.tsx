/** @vitest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
  type WikiPackagePublication,
} from '@/app/workshop/_lib/wiki-package-publication';

import { useWikiEntryEmbed } from './use-wiki-package-publication';

const fetch = vi.fn<typeof globalThis.fetch>();
const packageId = `mod:pub_v1_${'a'.repeat(32)}.wiki_pack`;
const characterUuid = '0198c0de-0000-7000-8000-000000000001';
const loreUuid = '0198c0de-0000-7000-8000-000000000002';
const entries: WikiPackagePublication['entries'] = [
  { entryId: characterUuid, kind: 'character', version: '1.2.0' },
  { entryId: loreUuid, kind: 'lore', version: '1.1.0' },
];

function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map(), shouldRetryOnError: false }}>
      {children}
    </SWRConfig>
  );
}

/** The resolver once the publication answer has been read. */
async function resolverFor(version: string) {
  const view = renderHook(() => useWikiEntryEmbed(packageId, version), { wrapper: Wrapper });
  const initial = view.result.current;
  await waitFor(() => expect(view.result.current).not.toBe(initial));
  return view.result.current;
}

describe('useWikiEntryEmbed', () => {
  beforeEach(() => {
    fetch.mockReset();
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('embeds an entry whose Wiki document was written against the release shown', async () => {
    fetch.mockResolvedValue(Response.json(wikiPackagePublicationCodec.encode({ packageId, published: true, entries })));

    const resolve = await resolverFor('1.2.0');

    expect(resolve(`entry_${characterUuid}`)).toBe(`/embed/characters/workshop/${characterUuid}`);
    // Written against another release of the package.
    expect(resolve(`entry_${loreUuid}`)).toBeNull();
    expect(resolve('entry_0198c0de-0000-7000-8000-000000000009')).toBeNull();
    expect(fetch).toHaveBeenCalledWith(wikiPackagePublicationApiPath(packageId), expect.anything());
  });

  it('embeds a Lore entry under its own route', async () => {
    fetch.mockResolvedValue(Response.json(wikiPackagePublicationCodec.encode({ packageId, published: true, entries })));

    const resolve = await resolverFor('1.1.0');

    expect(resolve(`entry_${loreUuid}`)).toBe(`/embed/lore/workshop/${loreUuid}`);
    expect(resolve(`entry_${characterUuid}`)).toBeNull();
  });

  it('embeds an entry on every release that holds the content its document was written from', async () => {
    fetch.mockResolvedValue(Response.json(wikiPackagePublicationCodec.encode({
      packageId,
      published: true,
      entries: [{ ...entries[0]!, contentVersions: ['1.2.0', '1.3.0'] }, { ...entries[1]!, contentVersions: ['1.1.0'] }],
    })));

    const resolve = await resolverFor('1.3.0');

    expect(resolve(`entry_${characterUuid}`)).toBe(`/embed/characters/workshop/${characterUuid}`);
    // 1.3.0 changed the Lore entry, so it keeps the raw preview.
    expect(resolve(`entry_${loreUuid}`)).toBeNull();
  });

  it('reads an answer without content versions as naming its source version alone', async () => {
    // Literal v1 bytes as a shared copy written before `contentVersions` holds them.
    fetch.mockResolvedValue(Response.json(JSON.parse(`{"schemaVersion":1,"data":{"packageId":"${packageId}","published":true,"entries":[{"entryId":"${characterUuid}","kind":"character","version":"1.2.0"}]}}`)));

    expect((await resolverFor('1.2.0'))(`entry_${characterUuid}`)).toBe(`/embed/characters/workshop/${characterUuid}`);
  });

  it('embeds nothing while the answer is unknown or cannot be decoded', async () => {
    fetch.mockResolvedValue(Response.json({ schemaVersion: 1, data: { packageId, published: true } }));
    const view = renderHook(() => useWikiEntryEmbed(packageId, '1.2.0'), { wrapper: Wrapper });

    expect(view.result.current(`entry_${characterUuid}`)).toBeNull();
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(view.result.current(`entry_${characterUuid}`)).toBeNull();
  });
});

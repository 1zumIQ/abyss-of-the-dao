/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { releaseBrowseCodec, type ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-browse';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { useReleaseBrowseController } from './use-release-browse-controller';

// The style dialog's code cannot be fetched, as after a deploy replaced its chunk.
vi.mock('@daoyuan/release-presentation/ui/client/entry-preview/StyleFileModal', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

const packageId = 'dlc:daoyuan.styled';
const version = '1.0.0';
const path = 'assets/style.css';
const emptyPage = { items: [], totalCount: 0, offset: 0, nextOffset: null };
const overview: ConsumerReleaseContentV1 = {
  openingPresets: [],
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: emptyPage, assets: emptyPage,
  styles: { items: [{ path, ordinal: 0, byteLength: 1 }], totalCount: 1, offset: 0, nextOffset: null },
};
const identity = { packageId, version, availability: 'available' as const, documentSha256: 'b'.repeat(64) };

function Session({ children }: Readonly<{ children: ReactNode }>) {
  const session = { status: 'ready' } as WorkshopConsumerRegistryContextValue;
  return <WorkshopConsumerRegistryContext.Provider value={session}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('release browse controller', () => {
  it('preserves an unrelated retry and drops a failed continuation when returning to the preview', async () => {
    const reply = Response.json(releaseBrowseCodec.encode({
      ...identity, view: { kind: 'readme', projection: {
        page: { source: 'a', offset: 0, totalByteLength: 2, totalLength: 2, nextOffset: 1 }, allowedImageUrls: [],
      } },
    }));
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new Error('Gallery unavailable'))
      .mockResolvedValueOnce(reply)
      .mockRejectedValueOnce(new Error('Next section unavailable')));
    const firstPage = {
      ...overview,
      assets: { ...emptyPage, totalCount: 51 },
      readme: { preview: '', totalByteLength: 2, truncated: true, allowedImageUrls: [] },
    };
    const { result } = renderHook(() => useReleaseBrowseController(identity, firstPage), { wrapper: Session });
    act(() => result.current.ensureAssetItems(50));
    await waitFor(() => expect(result.current.failures.assets).toBeDefined());
    act(() => result.current.showReadmeContinuation(0));
    await waitFor(() => expect(result.current.readmePage?.page?.source).toBe('a'));
    act(() => result.current.showNextReadme());
    await waitFor(() => expect(result.current.failures.readme).toBeDefined());
    act(() => result.current.showPreviousReadme());
    expect(result.current.readmePage).toBeNull();
    expect(result.current.failures.readme).toBeUndefined();
    expect(result.current.failures.assets?.view).toEqual({ kind: 'assets', offset: 50 });
  });

  it('fails the section, not the page, when the code of a detail dialog cannot load', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async () => Response.json(releaseBrowseCodec.encode({
      ...identity, view: { kind: 'style-detail', projection: { path, css: 'a{}' } },
    })));
    const view = renderHook(() => useReleaseBrowseController(identity, overview), { wrapper: Session });

    act(() => view.result.current.showStyleDetail(path));

    await waitFor(() => expect(view.result.current.failures['style-detail']?.details).toMatchObject({
      reason: 'module-load-failed', failureId: expect.any(String),
    }));
    expect(view.result.current.preview).toBeNull();
    expect(view.result.current.overview).toBe(overview);
    expect(view.result.current.pendingViews.has('style-detail')).toBe(false);
    expect(reported).toHaveBeenCalledOnce();
  });
});

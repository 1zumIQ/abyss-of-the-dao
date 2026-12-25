/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-document-presentation';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { useReleaseDocumentController } from './use-release-document-controller';

// The style dialog's code cannot be fetched, as after a deploy replaced its chunk.
vi.mock('./StyleModal', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

const packageId = 'dlc:daoyuan.styled';
const version = '1.0.0';
const path = 'assets/style.css';
const emptyPage = { items: [], totalCount: 0, truncated: false };
const overview: ConsumerReleaseContentV1 = {
  packageId, version, availability: 'available',
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: emptyPage, assets: emptyPage,
  styles: { items: [{ path, ordinal: 0, byteLength: 1 }], totalCount: 1, truncated: false },
  relations: { dependencies: [], conflicts: [], ineligibleComponentIds: [], totalCount: 0, truncated: false },
};
const releaseContent: WorkshopConsumerRegistryContextValue['releaseContent'] = {
  matchesEntries: vi.fn(),
  open: async () => overview,
  query: async () => ({ kind: 'style-detail', projection: {
    packageId, version, path, page: { offset: 0, source: 'a{}', totalLength: 3, totalByteLength: 3, nextOffset: null },
  } }),
};

function Session({ children }: Readonly<{ children: ReactNode }>) {
  const session = { releaseContent } as unknown as WorkshopConsumerRegistryContextValue;
  return <WorkshopConsumerRegistryContext.Provider value={session}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

afterEach(() => vi.restoreAllMocks());

describe('release document controller', () => {
  it('fails the section, not the page, when the code of a detail dialog cannot load', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderHook(() => useReleaseDocumentController(packageId, version), { wrapper: Session });
    act(() => view.result.current.load());
    await waitFor(() => expect(view.result.current.overview).not.toBeNull());

    act(() => view.result.current.showStyleDetail(path));

    await waitFor(() => expect(view.result.current.viewFailure).toMatchObject({
      reason: 'module-load-failed', failureId: expect.any(String),
    }));
    expect(view.result.current.styleDetail).toBeNull();
    expect(view.result.current.overview).toBe(overview);
    expect(view.result.current.pendingViews.has('style-detail')).toBe(false);
    expect(reported).toHaveBeenCalledOnce();
  });
});

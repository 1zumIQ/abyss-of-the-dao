import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { useWorkshopLoreDirectory } from './useWorkshopLoreDirectory';

const directory = {
  source: { kind: 'workshop', packages: [] },
  groups: [],
  searchSession: { sourceVersion: 'workshop', searchRevision: `sha256:${'a'.repeat(64)}`, token: 'b'.repeat(64) },
};
const load = vi.fn<() => Promise<Response>>();
const wrapper = ({ children }: { children: ReactNode }) => <WikiCatalogDataProvider>{children}</WikiCatalogDataProvider>;

beforeEach(() => {
  load.mockReset().mockImplementation(async () => Response.json(directory));
  vi.stubGlobal('fetch', load);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('Workshop Lore directory of an entry page', () => {
  it('gives the next entry the directory just loaded without another request', async () => {
    const Entry = () => <output>{useWorkshopLoreDirectory().notice?.state ?? 'shown'}</output>;
    const { rerender } = render(<Entry key="first" />, { wrapper });
    expect(await screen.findByText('shown')).toBeInTheDocument();

    rerender(<Entry key="next" />);

    expect(screen.getByText('shown')).toBeInTheDocument();
    expect(load).toHaveBeenCalledOnce();
  });

  it('loads again at once on refresh and supplies a new search session', async () => {
    const { result } = renderHook(() => useWorkshopLoreDirectory(), { wrapper });
    await waitFor(() => { expect(result.current.directory).toBeDefined(); });
    const session = result.current.directory!.searchSession;

    act(() => { result.current.refresh(); });

    await waitFor(() => { expect(result.current.directory!.searchSession).not.toBe(session); });
    expect(result.current.directory!.searchSession).toEqual(session);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads again at once when the reader retries a failed load', async () => {
    load.mockResolvedValueOnce(new Response(null, { status: 503 }));
    const { result } = renderHook(() => useWorkshopLoreDirectory(), { wrapper });
    await waitFor(() => { expect(result.current.notice?.state).toBe('error'); });

    act(() => { result.current.notice!.retry(); });

    await waitFor(() => { expect(result.current.directory).toEqual(directory); });
    expect(result.current.notice).toBeNull();
  });
});

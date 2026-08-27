/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import WorkshopModalEntryEmbedPage from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const loadWorkshopModalEntryMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
}));

vi.mock('@/modules/registry/server/modal-entry', () => ({
  loadWorkshopModalEntry: loadWorkshopModalEntryMock,
}));

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', () => ({
  EmbedModalBridge: ({ children, canonicalPath }: {
    children: ReactNode;
    canonicalPath: string;
  }) => (
    <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>{children}</div>
  ),
}));

vi.mock('@/modules/registry/ui/client/WorkshopModalContent', () => ({
  WorkshopModalContent: ({ detailHref }: { detailHref?: string }) => (
    <div data-testid="workshop-modal-content" data-detail-href={detailHref} />
  ),
}));

describe('Workshop modal entry embed page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    loadWorkshopModalEntryMock.mockReset();
  });

  it('announces the normalized exact entry path and exact release detail link', async () => {
    loadWorkshopModalEntryMock.mockResolvedValue({
      asset: { schemaVersion: 4, data: {} },
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
    });

    const ui = await WorkshopModalEntryEmbedPage({
      params: Promise.resolve({
        packageId: 'dlc%3Adaoyuan.cloud_guest',
        version: '1.2.0',
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
      }),
    });
    render(ui);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute(
      'data-canonical-path',
      '/workshop/embed/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc',
    );
    expect(screen.getByTestId('workshop-modal-content')).toHaveAttribute(
      'data-detail-href',
      '/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0',
    );
  });

  it('uses the scoped not-found surface for an unsupported target', async () => {
    loadWorkshopModalEntryMock.mockResolvedValue(null);

    await expect(WorkshopModalEntryEmbedPage({
      params: Promise.resolve({
        packageId: 'invalid',
        version: 'latest',
        entryId: 'regex',
      }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledOnce();
  });
});

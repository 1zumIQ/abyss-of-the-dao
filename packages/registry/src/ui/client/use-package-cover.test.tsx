/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopConsumerRegistryClient } from '@daoyuan/registry/client';
import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { registryQueryFailure } from '../../../testing/registry-query-failure';
import { usePackageCover } from './use-package-cover';

const packageId = 'dlc:daoyuan.opening';
const cover: PublicThumbnailV1 = {
  url: 'https://content.example.test/packages/opening/cover.webp',
  width: 600,
  height: 800,
  blurDataURL: 'data:image/webp;base64,AAAA',
};

/** The signed Registry index: one package has a cover. */
const readCover: WorkshopConsumerRegistryClient['packageCover'] = (id) => (id === packageId ? cover : null);

function renderCover(
  status: WorkshopConsumerRegistryContextValue['status'],
  packageCover = readCover,
  id = packageId,
  initialCover?: PublicThumbnailV1 | null,
) {
  const registry: WorkshopConsumerRegistryContextValue = {
    status,
    failureReason: null,
    registrySnapshotSource: status === 'ready' ? 'current' : null,
    consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover, packageName: vi.fn(), releaseIdentity: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
  return renderHook(() => usePackageCover(id, initialCover), {
    wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
      <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>
    ),
  }).result.current;
}

describe('package cover', () => {
  it('is pending until the Registry is ready', () => {
    expect(renderCover('loading')).toEqual({ status: 'pending' });
  });

  it.each(['ready', 'expired'] as const)('is the cover the %s Registry holds for the package', (status) => {
    expect(renderCover(status)).toEqual({ status: 'ready', thumbnail: cover });
  });

  it.each([
    ['its cover', { ...cover, url: 'https://content.example.test/server.webp' }],
    ['that it has none', null],
  ])('keeps the server cover, %s, until the pinned Index is available', (_, initialCover) => {
    for (const status of ['loading', 'failed'] as const) {
      expect(renderCover(status, readCover, packageId, initialCover)).toEqual({ status: 'ready', thumbnail: initialCover });
    }
    expect(renderCover('ready', readCover, packageId, initialCover)).toEqual({ status: 'ready', thumbnail: cover });
  });

  it('is the placeholder for a package without an image', () => {
    expect(renderCover('ready', readCover, 'dlc:daoyuan.other')).toEqual({ status: 'ready', thumbnail: null });
  });

  it('is the placeholder when the Registry cannot be loaded or read', () => {
    expect(renderCover('failed')).toEqual({ status: 'ready', thumbnail: null });
    expect(renderCover('ready', () => { throw registryQueryFailure(); })).toEqual({ status: 'ready', thumbnail: null });
  });
});

import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { NuqsAdapter } from 'nuqs/adapters/react';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import { consumerDirectoryPageCodec, type ConsumerDirectoryPageV1 } from '@daoyuan/registry/domain/public-index-query';
import { ConsumerRegistryActionsContext } from '@daoyuan/registry/ui/client/ConsumerRegistryActionsContext';
import { ConsumerDirectoryPage } from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { installDownloadCountsStub } from '../directory-interaction/instrumentation';

import './fixture.css';

/** The loaded public directory page in the Workshop directory shell, its title and work count leading the list head row. */
const page: ConsumerDirectoryPageV1 = {
  items: Array.from({ length: 12 }, (_, index) => ({
    packageId: `dlc:daoyuan.head_${String(index).padStart(2, '0')}`,
    type: 'dlc',
    publisher: null,
    thumbnail: null,
    latestRelease: {
      version: '1.0.0',
      displayName: `Directory work ${index + 1}`,
      summary: 'A directory entry.',
      tags: [],
      publishedAt: '2026-09-12T00:00:00.000Z',
    },
    recentAvailableVersions: ['1.0.0'],
  })),
  nextCursor: null,
};
const projection = consumerDirectoryPageCodec.encode(page);

const unsupported = async (): Promise<never> => { throw new Error('Unsupported Registry operation in the head fixture.'); };
const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  consumerRegistry: { query: unsupported, collection: () => [], packageCover: () => null },
  releaseContent: { matchesEntries: unsupported, open: unsupported, query: unsupported },
  retry: async () => true,
  copyPinnedBytesForPreview: unsupported,
  cardManifest: unsupported,
};
const actions: ConsumerRegistryActions = {
  slots: {
    DirectoryPackageAction: () => null,
    DirectoryPackageStatus: () => null,
    ExactReleaseAction: () => null,
    RegistryStatus: () => null,
    UnavailablePackageAction: () => null,
  },
  installedPackageIds: new Set(),
  isPackageUpdatable: () => false,
};

installDownloadCountsStub();
createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale="en">
    <AppRouterContext.Provider value={createFixtureAppRouter('directory-head-fixture')}>
      <NuqsAdapter>
        <WorkshopConsumerRegistryContext.Provider value={registry}>
          <ConsumerRegistryActionsContext.Provider value={actions}>
            <ToastProvider>
              <div className="c-workshop-shell c-workshop-shell--directory">
                <main className="c-workshop-main" id="workshop-main-content">
                  <ConsumerDirectoryPage initialProjection={projection} />
                </main>
              </div>
            </ToastProvider>
          </ConsumerRegistryActionsContext.Provider>
        </WorkshopConsumerRegistryContext.Provider>
      </NuqsAdapter>
    </AppRouterContext.Provider>
  </LocaleProvider>,
);

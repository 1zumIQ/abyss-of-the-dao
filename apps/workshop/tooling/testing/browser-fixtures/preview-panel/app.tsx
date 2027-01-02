import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, House } from 'lucide-react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { SWRConfig } from 'swr';

import { Button } from '@daoyuan/ui/button';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';
import {
  PreviewPanelContent,
  type PreviewPanelContentProps,
} from '@daoyuan/previewer/workshop/panel/PreviewPanelContent';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { ConsumerExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';
import { ConsumerRegistryActionsContext } from '@daoyuan/registry/ui/client/ConsumerRegistryActionsContext';
import { WorkshopConsumerRegistryContext } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';
import { presentWorkshopPreviewUiMessage } from '@daoyuan/previewer/workshop/session/failure-messages';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import { previewDetails, previewProjection, unavailable } from '@daoyuan/previewer/testing/preview-panel-fixture';
import { firstPage, nextPage, registry, release, releasePage } from './read-models';

import '@daoyuan/registry/ui/registry.css';
import '@daoyuan/release-presentation/ui/workshop-modal.css';
import './fixture.css';

const originalFetch = window.fetch;
window.fetch = (input, init) => input === nextPage.path
  ? Promise.resolve(Response.json(nextPage.response))
  : originalFetch(input, init);

const parameters = new URLSearchParams(window.location.search);
const emptyPreview = parameters.has('dismissal');
const preview: PreviewPanelContentProps['preview'] = {
  presentMessage: (message, locale) => presentWorkshopPreviewUiMessage(message, locale, presentWorkshopRegistryFailure),
  state: {
    analysis: emptyPreview
      ? { status: 'no-verdict', verdict: null, reason: 'pending-card-context' }
      : { status: 'verdict', verdict: 'valid', reason: null },
    readOnly: false,
    card: emptyPreview ? null : { status: 'exact', coreVersion: '51.0.0' },
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: emptyPreview ? createEmptyLocalPreviewProjectionV1() : previewProjection,
  },
  revision: 1,
  actionError: null,
  registry: { status: 'available', error: null },
  tavern: { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
  localDetails: {
    ...previewDetails,
    loadNode: async (request, options) => {
      if (parameters.has('hold-details')) {
        const response = await fetch(`/fixture/node-detail?ownerId=${encodeURIComponent(request.ownerId)}`);
        if (!response.ok) throw new Error('Fixture detail unavailable');
      }
      return previewDetails.loadNode(request, options);
    },
  },
  actions: {
    activateTavernBridge: unavailable,
    start: unavailable,
    importCardFile: unavailable,
    captureTavernSnapshot: unavailable,
    setPackageIntent: unavailable,
    repair: unavailable,
    undo: unavailable,
    resetChanges: unavailable,
    applyDirectSwitch: unavailable,
    applyPackageContent: unavailable,
    restoreReplacementTargets: unavailable,
    prepareTavernApply: unavailable,
    applyTavernPrepared: unavailable,
    cancelTavernPrepared: unavailable,
  },
};

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a {...props} href={href} />;
}

const router = createFixtureAppRouter('preview-panel-fixture');

const EmptyAction = () => null;

function ShowToastAction() {
  const { showToast } = useToast();
  return (
    <Button
      type="button"
      onClick={() => showToast({ message: 'Preview notification', persistent: true })}
    >
      Show preview notification
    </Button>
  );
}

const registryActions = {
  slots: {
    DirectoryPackageAction: EmptyAction,
    DirectoryPackageStatus: EmptyAction,
    ExactReleaseAction: () => <Button type="button" size="lg">Add to preview</Button>,
    RegistryStatus: EmptyAction,
    UnavailablePackageAction: EmptyAction,
  },
  installedPackageIds: new Set<string>(),
  isPackageUpdatable: () => false,
};

function App() {
  const [expanded, setExpanded] = useState(parameters.get('expanded') !== 'false');
  const [outsideActions, setOutsideActions] = useState(0);
  return (
    <ToastProvider>
      <div className="c-workshop-shell">
        <header className="c-workshop-header fixture-header" aria-label="Workshop navigation">
          <a href="/workshop">Workshop</a>
        </header>
        <MobileShell
          title="Workshop"
          tabs={[
            { key: 'directory', label: 'Directory', href: '#directory', icon: House, active: true },
            { key: 'configurations', label: 'Configurations', href: '#configurations', icon: BookOpen },
          ]}
          linkComponent={Link}
          navigationLabel="Workshop tabs"
        >
          <main className="c-workshop-main">
            {parameters.has('dismissal') ? <>
              <h1>Preview dismissal fixture</h1>
              {/* Mirrors the release gallery thumbnail: the press starts on a child image and can
                  end on the parent button's own padding, so the click retargets to the button. */}
              <button
                aria-label="Image action"
                className="fixture-image-action"
                type="button"
                onClick={() => setOutsideActions((count) => count + 1)}
              >
                {/* oxlint-disable-next-line nextjs/no-img-element */}
                <img
                  alt=""
                  draggable={false}
                  height={96}
                  src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%23b44'/%3E%3C/svg%3E"
                  width={96}
                />
              </button>
              <button type="button" onClick={() => setOutsideActions((count) => count + 1)}>
                Outside action
              </button>
              <p role="status">Outside actions: {outsideActions}</p>
            </> : <ConsumerRegistryActionsContext.Provider value={registryActions}>
              <ConsumerExactReleasePage
                initialProjection={releasePage}
                initialContent={firstPage}
                packageId={release.packageId}
                version={release.version}
              />
            </ConsumerRegistryActionsContext.Provider>}
            <ShowToastAction />
            <PreviewPanelContent
              expanded={expanded}
              onExpandedChange={setExpanded}
              onViewRequest={() => undefined}
              preview={preview}
              viewRequest={null}
            />
          </main>
        </MobileShell>
      </div>
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={router}>
    <PathnameContext.Provider value={window.location.pathname}>
      <WorkshopConsumerRegistryContext.Provider value={registry}>
        <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
          <App />
        </SWRConfig>
      </WorkshopConsumerRegistryContext.Provider>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>,
);

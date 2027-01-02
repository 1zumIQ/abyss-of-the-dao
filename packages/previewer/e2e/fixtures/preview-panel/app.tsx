import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, House } from 'lucide-react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { SWRConfig } from 'swr';

import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';
import {
  PreviewPanelContent,
  type PreviewPanelContentProps,
} from '@daoyuan/previewer/workshop/panel/PreviewPanelContent';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import {
  configurationPreviewDetails,
  configurationPreviewProjection,
  previewDetails,
  previewProjection,
  unavailableActions,
} from '@daoyuan/previewer/testing/preview-panel-fixture';

import './fixture.css';

/*
 * The dock over a page, from the URL: `dismissal` reads no card, `configuration` reads the configuration canvas's
 * sample card with its conflict and three undo steps, and `expanded=false` starts collapsed.
 */
const parameters = new URLSearchParams(window.location.search);
const emptyPreview = parameters.has('dismissal');
const configuration = parameters.has('configuration');
const settled = async () => true;
const preview: PreviewPanelContentProps['preview'] = {
  presentMessage: () => 'Preview action unavailable',
  state: {
    analysis: emptyPreview
      ? { status: 'no-verdict', verdict: null, reason: 'pending-card-context' }
      : { status: 'verdict', verdict: configuration ? 'invalid' : 'valid', reason: null },
    readOnly: false,
    card: emptyPreview ? null : { status: 'exact', coreVersion: configuration ? '5.5.0' : '51.0.0' },
    baseline: 0,
    undoDepth: configuration ? 3 : 0,
    packageIntentDirection: null,
    projection: emptyPreview ? createEmptyLocalPreviewProjectionV1()
      : configuration ? configurationPreviewProjection() : previewProjection,
  },
  revision: 1,
  actionError: null,
  registry: { status: 'available', error: null },
  tavern: { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
  localDetails: configuration ? configurationPreviewDetails : {
    ...previewDetails,
    loadNode: async (request, options) => {
      if (parameters.has('hold-details')) {
        const response = await fetch(`/fixture/node-detail?ownerId=${encodeURIComponent(request.ownerId)}`);
        if (!response.ok) throw new Error('Fixture detail unavailable');
      }
      return previewDetails.loadNode(request, options);
    },
  },
  actions: configuration
    ? { ...unavailableActions, repair: async () => 'applied' as const, undo: settled, resetChanges: settled }
    : unavailableActions,
};

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a {...props} href={href} />;
}

const router = createFixtureAppRouter('preview-panel-fixture');

function App() {
  const [expanded, setExpanded] = useState(parameters.get('expanded') !== 'false');
  const [viewRequest, setViewRequest] = useState<PreviewPanelContentProps['viewRequest']>(null);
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
            <h1>Preview dismissal fixture</h1>
            {configuration ? (
              // A directory's worth of cards behind the dock.
              <ul aria-label="Directory" className="fixture-directory">
                {Array.from({ length: 24 }, (_, index) => <li key={index}>Work {index + 1}</li>)}
              </ul>
            ) : null}
            {/* Mirrors the release gallery thumbnail: the press starts on a child image and can
                end on the parent button's own padding, so the click retargets to the button. */}
            <button
              aria-label="Image action"
              className="fixture-image-action"
              type="button"
              onClick={() => setOutsideActions((count) => count + 1)}
            >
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
            <PreviewPanelContent
              expanded={expanded}
              onExpandedChange={setExpanded}
              onViewRequest={setViewRequest}
              preview={preview}
              viewRequest={viewRequest}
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
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <App />
      </SWRConfig>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>,
);

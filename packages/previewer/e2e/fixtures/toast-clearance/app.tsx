import { useState } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server.browser';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { SWRConfig } from 'swr';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { PreviewPanelContent, type PreviewPanelContentProps } from '@daoyuan/previewer/workshop/panel/PreviewPanelContent';
import { previewDetails, unavailableActions } from '@daoyuan/previewer/testing/preview-panel-fixture';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';

import './fixture.css';

const preview: PreviewPanelContentProps['preview'] = {
  presentMessage: () => 'Preview action unavailable',
  state: {
    analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
    readOnly: false,
    card: null,
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: createEmptyLocalPreviewProjectionV1(),
  },
  revision: 1,
  actionError: null,
  registry: { status: 'available', error: null },
  tavern: { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
  localDetails: previewDetails,
  actions: unavailableActions,
};

/** Serves the preview in the page's HTML and hydrates it, as Workshop's directory does. */
const hydrated = new URLSearchParams(window.location.search).has('hydrated');

function Content() {
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(hydrated);
  const { showToast } = useToast();
  return (
    <main className="c-workshop-main fixture-page" data-hydrated={hydrated || undefined}>
      <h1>Toast clearance fixture</h1>
      <button type="button" onClick={() => showToast({ message: 'Preview notification', persistent: true })}>
        Show notification
      </button>
      <button type="button" onClick={() => setShown((value) => !value)}>
        {shown ? 'Hide preview' : 'Show preview'}
      </button>
      {shown && (
        <PreviewPanelContent
          expanded={expanded}
          onExpandedChange={setExpanded}
          onViewRequest={() => undefined}
          preview={preview}
          viewRequest={null}
        />
      )}
    </main>
  );
}

const app = (
  <AppRouterContext.Provider value={createFixtureAppRouter('toast-clearance-fixture')}>
    <PathnameContext.Provider value={window.location.pathname}>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ToastProvider><Content /></ToastProvider>
      </SWRConfig>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>
);

const root = document.getElementById('root')!;
if (hydrated) {
  root.innerHTML = renderToString(app);
  hydrateRoot(root, app);
} else {
  createRoot(root).render(app);
}

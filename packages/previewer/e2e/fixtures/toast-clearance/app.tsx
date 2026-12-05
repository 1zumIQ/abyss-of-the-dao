import { useState } from 'react';
import { createRoot } from 'react-dom/client';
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
  registry: { status: 'available', source: 'current', error: null },
  tavern: { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
  localDetails: previewDetails,
  actions: unavailableActions,
};

function Content() {
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(false);
  const { showToast } = useToast();
  return (
    <main className="c-workshop-main fixture-page">
      <h1>Toast clearance fixture</h1>
      <button type="button" onClick={() => showToast({ message: 'Preview notification', persistent: true })}>
        Show notification
      </button>
      <button type="button" onClick={() => setShown((value) => !value)}>
        {shown ? 'Hide preview' : 'Show preview'}
      </button>
      {shown && <PreviewPanelContent expanded={expanded} onExpandedChange={setExpanded} preview={preview} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={createFixtureAppRouter('toast-clearance-fixture')}>
    <PathnameContext.Provider value={window.location.pathname}>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ToastProvider><Content /></ToastProvider>
      </SWRConfig>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>,
);

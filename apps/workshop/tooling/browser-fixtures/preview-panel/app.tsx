import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, House } from 'lucide-react';

import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';
import {
  WorkshopPreviewPanelContent,
  type WorkshopPreviewPanelContentProps,
} from '@/modules/local-preview/ui/panel/WorkshopPreviewPanelContent';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model/empty-projection';

const unavailable = async (): Promise<never> => {
  throw new Error('Preview session actions are outside this dismissal fixture.');
};

const preview: WorkshopPreviewPanelContentProps['preview'] = {
  state: {
    analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
    readOnly: false,
    card: null,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: createEmptyLocalPreviewProjectionV1(),
  },
  revision: 1,
  actionError: null,
  registry: { status: 'available', source: 'current', error: null },
  tavern: { bridge: { status: 'unavailable' }, operation: { status: 'idle' }, snapshotAvailable: false },
  localDetails: { loadNode: unavailable, loadEntryContent: unavailable },
  actions: {
    activateTavernBridge: unavailable,
    start: unavailable,
    importCardFile: unavailable,
    captureTavernSnapshot: unavailable,
    setPackageIntent: unavailable,
    selectComponent: unavailable,
    repair: unavailable,
    undo: unavailable,
    resetChanges: unavailable,
    hydrateReleaseDocuments: unavailable,
    applyDirectSwitch: unavailable,
    applyPackageContent: unavailable,
    prepareTavernApply: unavailable,
    applyTavernPrepared: unavailable,
    cancelTavernPrepared: unavailable,
  },
};

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a {...props} href={href} />;
}

function App() {
  const [expanded, setExpanded] = useState(true);
  const [outsideActions, setOutsideActions] = useState(0);
  return (
    <ToastProvider>
      <div className="c-workshop-shell">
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
            <button type="button" onClick={() => setOutsideActions((count) => count + 1)}>
              Outside action
            </button>
            <p role="status">Outside actions: {outsideActions}</p>
          </main>
          <WorkshopPreviewPanelContent expanded={expanded} onExpandedChange={setExpanded} preview={preview} />
        </MobileShell>
      </div>
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

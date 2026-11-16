import { createRoot } from 'react-dom/client';

import { ConfigurationWorkbench } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { heavyConfigurationGraph } from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import 'tailwindcss/preflight.css';
import './fixture.css';

const empty = createEmptyLocalPreviewProjectionV1();
const pending = () => new Promise<never>(() => undefined);

function App() {
  return (
    <main>
      <ConfigurationWorkbench
        graph={heavyConfigurationGraph()}
        overlay={empty.overlay}
        diff={empty.diff}
        hasCard
        revision={1}
        checking={false}
        applyPackageContentAction={async () => true}
        applySwitchAction={async () => true}
        loadEntryContentDetail={pending}
        loadNodeDetail={pending}
        setPackageIntent={async () => true}
        undoDepth={0}
        mutationDisabled={false}
        onUndo={() => undefined}
        onResetAll={() => undefined}
        commandBar={({ openChecks }) => (
          <button onClick={openChecks} type="button">Verdict</button>
        )}
      />
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing fixture root');
createRoot(root).render(<App />);

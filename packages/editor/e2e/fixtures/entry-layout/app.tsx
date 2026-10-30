import '@daoyuan/ui/account-settings-dialog.css';
import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';
import { Topbar } from '@daoyuan/ui/topbar';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

import { DraftEditorShell } from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';
import { EntryWorkspace } from '@daoyuan/editor/authoring/ui/editor/entries/EntryWorkspace';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import { createEntryLayoutReadModels, type EntryLayoutFixtureMode } from './read-models';

import '@daoyuan/editor/authoring/ui/editor/editor.css';
import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';
import './fixture.css';

declare const __ENTRY_LAYOUT_FIXTURE_MODE__: EntryLayoutFixtureMode;
const { draftId, models, initialList, editor } = createEntryLayoutReadModels(__ENTRY_LAYOUT_FIXTURE_MODE__);
const params = new URLSearchParams(window.location.search);
const initialEntry = params.has('list') ? null : models[0]!;
const router = createFixtureAppRouter('entry-layout-fixture');

createRoot(document.getElementById('root')!).render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={window.location.pathname}>
        <div className="c-workshop-shell">
          {params.has('topbar') ? (
            <header className="c-workshop-header" aria-label="Workshop navigation"><Topbar>Workshop</Topbar></header>
          ) : <header className="c-workshop-header fixture-header" aria-label="Workshop navigation">Workshop</header>}
          <main className="c-workshop-main">
            <DraftEditorShell editor={editor} scriptEditingEnabled={__ENTRY_LAYOUT_FIXTURE_MODE__ === 'script'}>
              <EntryWorkspace
                assets={{ draftId, revision: 1, assets: [] }}
                editable
                initialEntry={initialEntry}
                initialList={initialList}
              />
            </DraftEditorShell>
          </main>
        </div>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </SWRConfig>,
);

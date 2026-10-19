import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

import { DraftEditorShell } from '@/modules/authoring/ui/editor/DraftEditorShell';
import { EntryWorkspace } from '@/modules/authoring/ui/editor/entries/EntryWorkspace';

import { createFixtureAppRouter } from '../fixture-app-router';

import { createEntryLayoutReadModels } from './read-models';

import '@/modules/authoring/ui/editor/editor.css';
import '@/modules/authoring/ui/editor/entries/entries.css';
import './fixture.css';

declare const __ENTRY_LAYOUT_FIXTURE_MODE__: 'worldbook' | 'long-regex';
const { draftId, models, initialList, editor } = createEntryLayoutReadModels(__ENTRY_LAYOUT_FIXTURE_MODE__);
const initialEntry = new URLSearchParams(window.location.search).has('list') ? null : models[0]!;
const router = createFixtureAppRouter('entry-layout-fixture');

createRoot(document.getElementById('root')!).render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={window.location.pathname}>
        <div className="c-workshop-shell">
          <header className="c-workshop-header fixture-header" aria-label="Workshop navigation">Workshop</header>
          <main className="c-workshop-main">
            <DraftEditorShell editor={editor}>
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

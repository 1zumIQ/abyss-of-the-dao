import '@daoyuan/ui/account-settings-dialog.css';
import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

import { DraftEditorShell } from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';
import { VersionSubmissionWorkspace } from '@daoyuan/editor/authoring/ui/editor/release/VersionSubmissionWorkspace';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import { createReleaseLayoutEditor } from './read-models';

import '@daoyuan/editor/authoring/ui/editor/editor.css';
import '@daoyuan/editor/authoring/ui/editor/release/release.css';
import './fixture.css';

const params = new URLSearchParams(window.location.search);
if (params.get('theme') === 'light') document.documentElement.dataset.theme = 'light';
const editor = createReleaseLayoutEditor(params.has('large') ? 'large' : 'small');
const router = createFixtureAppRouter('release-layout-fixture');

createRoot(document.getElementById('root')!).render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={window.location.pathname}>
        <div className="c-workshop-shell">
          <header className="c-workshop-header fixture-header" aria-label="Workshop navigation">Workshop</header>
          <main className="c-workshop-main">
            <DraftEditorShell editor={editor}>
              <VersionSubmissionWorkspace editor={editor} />
            </DraftEditorShell>
          </main>
        </div>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </SWRConfig>,
);

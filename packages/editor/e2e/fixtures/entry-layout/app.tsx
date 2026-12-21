import '@daoyuan/ui/account-settings-dialog.css';
import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';
import { Topbar } from '@daoyuan/ui/topbar';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

import { DraftEditorShell } from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';
import { EntryWorkspace } from '@daoyuan/editor/authoring/ui/editor/entries/EntryWorkspace';
import { BasicInformationForm } from '@daoyuan/editor/authoring/ui/editor/basic/BasicInformationForm';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import { createEntryLayoutReadModels, type EntryLayoutFixtureMode } from './read-models';

import '@daoyuan/editor/authoring/ui/editor/editor.css';
import '@daoyuan/editor/authoring/ui/editor/entries/entries.css';
import '@daoyuan/editor/authoring/ui/editor/basic/basic.css';
import './fixture.css';

declare const __ENTRY_LAYOUT_FIXTURE_MODE__: EntryLayoutFixtureMode;
const { draftId, models, initialList, editor: unpublishedEditor } = createEntryLayoutReadModels(__ENTRY_LAYOUT_FIXTURE_MODE__);
const params = new URLSearchParams(window.location.search);
// `?published` gives the package a published release, so Basic info offers version bumps after it.
const editor = params.has('published')
  ? {
      ...unpublishedEditor,
      latestRelease: {
        releaseId: '019f7920-0000-7000-8000-000000000200',
        version: '1.1.0',
        publishedAt: '2026-09-01T00:00:00Z',
      },
    } as typeof unpublishedEditor
  : unpublishedEditor;
const showBasic = window.location.pathname.endsWith('/basic');
const initialEntry = params.has('list') ? null : models[0]!;
const router = createFixtureAppRouter('entry-layout-fixture');
const basic = {
  draftId,
  revision: 1,
  version: '1.2.0',
  displayName: 'A thoughtfully edited work',
  summary: 'A concise description that gives readers a useful preview of this work.',
  tags: [],
  updatedAt: '2026-10-13T00:00:00Z',
};
const coverAsset = {
  assetId: 'asset_019f7920-0000-7000-8000-000000000100',
  label: 'Package cover',
  path: 'assets/cover.webp',
  source: 'draft_private' as const,
  mimeType: 'image/webp' as const,
  width: 1600,
  height: 900,
  byteLength: 248_320,
  previewTarget: { kind: 'draft_asset' as const, draftId, assetId: 'asset_019f7920-0000-7000-8000-000000000100', contentVersion: 'a'.repeat(64) },
};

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
              {showBasic ? (
                <BasicInformationForm
                  editable
                  initial={basic}
                  initialAssets={{ draftId, revision: 1, assets: params.has('cover') ? [coverAsset] : [] }}
                />
              ) : (
                <EntryWorkspace
                  assets={{ draftId, revision: 1, assets: [] }}
                  editable
                  initialEntry={initialEntry}
                  initialList={initialList}
                />
              )}
            </DraftEditorShell>
          </main>
        </div>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </SWRConfig>,
);

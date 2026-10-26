import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { SWRConfig } from 'swr';

import { createUnprovisionedAuthoringDashboard, type WorkshopAuthoringDashboardPackageV1 } from '@daoyuan/editor/authoring/domain';
// Isolated browser fixture exercises the list owner without authentication transport.
import { AuthoringDashboard } from '@daoyuan/editor/authoring/ui/dashboard/AuthoringDashboard';
import { DraftEditorShell } from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';
import { ReadmeEditor } from '@daoyuan/editor/authoring/ui/editor/readme/ReadmeEditor';
import { useDraftCoordinator } from '@daoyuan/editor/authoring/ui/state/draft-editor-provider';
// Exercise uncached lightbox media without the gallery preloading its thumbnails.
import { ImageLightbox } from '@daoyuan/registry/ui/client/ImageLightbox';

import { createEntryLayoutReadModels } from '../entry-layout/read-models';
import { createFixtureAppRouter } from '../fixture-app-router';

import '@daoyuan/editor/authoring/ui/dashboard/dashboard.css';
import '@daoyuan/editor/authoring/ui/editor/editor.css';
import '@daoyuan/editor/authoring/ui/editor/readme/readme.css';
import '@daoyuan/registry/ui/registry.css';

const parameters = new URLSearchParams(window.location.search);
const { draftId, editor } = createEntryLayoutReadModels();
const readme = '# Motion fixture\n\nKeep this text while switching views.';
const dashboard = {
  ...createUnprovisionedAuthoringDashboard(),
  packages: ['Zinnia', 'Aster', 'Birch'].map((displayName, index): WorkshopAuthoringDashboardPackageV1 => ({
    packageRecordId: `019b1022-8a8e-7a86-96e8-3d458ac3900${index}`,
    packageId: `${index === 1 ? 'dlc:daoyuan' : 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}.${displayName.toLowerCase()}`,
    packageType: index === 1 ? 'dlc' : 'mod',
    createdByProfileId: null,
    slug: displayName.toLowerCase(),
    displayName,
    stage: index === 2 ? 'rejected' : 'draft',
    version: '1.0.0',
    isReadOnly: false,
    removedAt: null,
    latestRelease: null,
    latestRejection: null,
    thumbnailPreview: null,
    actions: [{ kind: 'edit', draftId }],
    lastChangedAt: `2026-07-${20 - index}T01:00:00.000Z`,
  })),
};
const images = [
  ...['coral', 'teal', 'gold'].map((color, index) => ({
    label: `Image ${index + 1}`,
    url: parameters.has('delayed-image') && index === 2
      ? '/motion-third.svg'
      : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${color}"/></svg>`)}`,
    width: 640,
    height: 480,
  })),
  null,
];

function LightboxFixture() {
  const [index, setIndex] = useState<number | null>(null);
  return <>
    <button type="button" onClick={() => setIndex(0)}>Open images</button>
    <ImageLightbox images={images} index={index} onNavigate={setIndex} onClose={() => setIndex(null)} />
  </>;
}

function ExternalReadmeUpdate() {
  const coordinator = useDraftCoordinator();
  return (
    <button
      type="button"
      onClick={() => coordinator.update('readme', '# External update\n\nThe editor adopted this value.')}
    >
      Replace README externally
    </button>
  );
}

function App() {
  if (parameters.has('lightbox')) return <LightboxFixture />;
  if (parameters.has('readme')) return (
    <DraftEditorShell editor={editor}>
      <ReadmeEditor
        assets={[]}
        editable={!parameters.has('readonly')}
        initial={{ draftId, revision: 1, readme, byteLength: new TextEncoder().encode(readme).byteLength }}
      />
      {parameters.has('external-update') ? <ExternalReadmeUpdate /> : null}
    </DraftEditorShell>
  );
  return <AuthoringDashboard dashboard={dashboard} />;
}

createRoot(document.getElementById('root')!).render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <AppRouterContext.Provider value={createFixtureAppRouter('interaction-motion')}>
      <PathnameContext.Provider value={window.location.pathname}>
        <main className="c-workshop-main"><App /></main>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </SWRConfig>,
);

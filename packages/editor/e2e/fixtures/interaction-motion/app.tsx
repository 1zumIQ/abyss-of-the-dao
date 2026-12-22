import { createRoot } from 'react-dom/client';
import { useMemo, useState } from 'react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { SWRConfig } from 'swr';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { BookOpen, PencilLine, Settings, ShieldCheck } from 'lucide-react';

import { createUnprovisionedAuthoringDashboard, type WorkshopAuthoringDashboardPackageV1 } from '@daoyuan/editor/authoring/domain';
import {
  AUTHORING_DASHBOARD_STAT_SELECTIONS,
  DEFAULT_AUTHORING_DASHBOARD_QUERY,
  type AuthoringDashboardStat,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
// Isolated browser fixture exercises the list owner without authentication transport.
import { AuthoringDashboard } from '@daoyuan/editor/authoring/ui/dashboard/AuthoringDashboard';
import { DraftEditorShell } from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';
import { ReadmeEditor } from '@daoyuan/editor/authoring/ui/editor/readme/ReadmeEditor';
import { useDraftCoordinator } from '@daoyuan/editor/authoring/ui/state/draft-editor-provider';
import { createEntryLayoutReadModels } from '../entry-layout/read-models';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import '@daoyuan/editor/authoring/ui/dashboard/dashboard.css';
import '@daoyuan/editor/authoring/ui/editor/editor.css';
import '@daoyuan/editor/authoring/ui/editor/readme/readme.css';

const parameters = new URLSearchParams(window.location.search);
const mixedStatus = parameters.has('mixed-status');
const { draftId, editor } = createEntryLayoutReadModels();
const readme = '# Motion fixture\n\nKeep this text while switching views.';
const baseDashboard = {
  ...createUnprovisionedAuthoringDashboard(),
  packages: ['Zinnia', 'Aster', 'Birch'].map((displayName, index): WorkshopAuthoringDashboardPackageV1 => ({
    packageRecordId: `019b1022-8a8e-7a86-96e8-3d458ac3900${index}`,
    packageId: `${index === 1 ? 'dlc:daoyuan' : 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}.${displayName.toLowerCase()}`,
    packageType: index === 1 ? 'dlc' : 'mod',
    createdByProfileId: null,
    slug: displayName.toLowerCase(),
    displayName,
    stage: mixedStatus && index === 1 ? 'published' : index === 2 ? 'rejected' : 'draft',
    version: '1.0.0',
    isReadOnly: mixedStatus && index === 1,
    removedAt: null,
    latestRelease: mixedStatus && index === 1 ? {
      releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
      version: '20260718.20260719.20260720',
      publishedAt: '2026-07-18T00:00:00.000Z',
    } : null,
    latestRejection: null,
    thumbnailPreview: null,
    actions: mixedStatus && index === 1
      ? [{ kind: 'release', releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008' }]
      : [{ kind: 'edit', draftId }],
    lastChangedAt: `2026-07-${20 - index}T01:00:00.000Z`,
  })),
};

const largePackages = Array.from({ length: 120 }, (_, index): WorkshopAuthoringDashboardPackageV1 => ({
  ...baseDashboard.packages[index % baseDashboard.packages.length],
  packageRecordId: `019b1022-8a8e-7a86-96e8-${String(index).padStart(12, '0')}`,
  packageId: `mod:fixture.large-${String(index + 1).padStart(3, '0')}`,
  slug: `large-${String(index + 1).padStart(3, '0')}`,
  displayName: `Large fixture work ${String(index + 1).padStart(3, '0')}`,
  lastChangedAt: new Date(Date.UTC(2026, 6, 20 - index, 1)).toISOString(),
}));

function inStat(item: WorkshopAuthoringDashboardPackageV1, stat: AuthoringDashboardStat): boolean {
  const { type, stages } = AUTHORING_DASHBOARD_STAT_SELECTIONS[stat];
  return (stat !== 'published' || item.latestRelease !== null)
    && (type === undefined || item.packageType === type)
    && (stages === undefined || stages.includes(item.stage));
}

function filterDashboardPackages(
  packages: readonly WorkshopAuthoringDashboardPackageV1[],
  query: WorkshopAuthoringDashboardQueryV1,
) {
  const normalizedQuery = query.query.normalize('NFC').trim().toLowerCase();
  const filtered = packages.filter((item) => (
    (query.type === 'all' || item.packageType === query.type)
    && (query.stage === 'all' || item.stage === query.stage)
    && (query.stat === 'all' || inStat(item, query.stat))
    && (!normalizedQuery || [item.displayName, item.packageId, item.slug]
      .some((value) => value.toLowerCase().includes(normalizedQuery)))
  ));
  if (query.sort === 'name') {
    filtered.sort((left, right) => left.displayName.localeCompare(right.displayName));
  } else {
    filtered.sort((left, right) => right.lastChangedAt.localeCompare(left.lastChangedAt));
  }
  return filtered;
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
  const [query, setQuery] = useState(DEFAULT_AUTHORING_DASHBOARD_QUERY);
  const admin = parameters.has('admin');
  const sourcePackages = parameters.has('large-dashboard') ? largePackages : baseDashboard.packages;
  const allPackages = admin && query.ownership === 'others'
    ? sourcePackages.map((item) => ({ ...item, displayName: `Other author: ${item.displayName}` }))
    : sourcePackages;
  const matchingPackages = useMemo(() => filterDashboardPackages(allPackages, query), [allPackages, query]);
  const dashboard = {
    ...baseDashboard,
    permissions: { ...baseDashboard.permissions, canCreateDlc: admin },
    packages: matchingPackages.slice(query.offset, query.offset + query.limit),
    counts: admin ? {
      ownedModCount: query.ownership === 'mine' ? allPackages.filter((item) => item.packageType === 'mod').length : 0,
      manageableDlcCount: allPackages.filter((item) => inStat(item, 'dlc')).length,
      mutableDraftCount: allPackages.filter((item) => inStat(item, 'drafts')).length,
      pendingReviewCount: allPackages.filter((item) => inStat(item, 'review')).length,
      publishedPackageCount: allPackages.filter((item) => inStat(item, 'published')).length,
    } : { ...baseDashboard.counts, ownedModCount: baseDashboard.packages.filter((item) => item.packageType === 'mod').length },
  };
  const renderDashboard = () => <AuthoringDashboard
    dashboard={dashboard}
    counts={{ ...dashboard.counts, modCount: allPackages.filter((item) => item.packageType === 'mod').length }}
    list={{ packages: dashboard.packages, totalCount: matchingPackages.length }}
    query={query}
    onQueryChange={setQuery}
  />;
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
  if (parameters.has('mobile-shell')) return (
    <MobileShell
      title="Workshop"
      brand={parameters.get('locale') === 'zh' ? '道渊工坊' : 'Workshop'}
      linkComponent={FixtureLink}
      tabs={[
        { key: 'directory', label: 'Directory', href: '#directory', icon: BookOpen },
        { key: 'settings', label: 'Settings', href: '#settings', icon: Settings },
        { key: 'creator', label: 'Creator', href: '#creator', icon: PencilLine, active: true },
        { key: 'management', label: 'Management', href: '#management', icon: ShieldCheck },
      ]}
      menuFooterItems={[{ kind: 'action', key: 'settings', label: 'Settings', icon: Settings }]}
    >
      {renderDashboard()}
    </MobileShell>
  );
  return renderDashboard();
}

function FixtureLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={parameters.get('locale') === 'zh' ? 'zh' : 'en'}>
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <AppRouterContext.Provider value={createFixtureAppRouter('interaction-motion')}>
        <PathnameContext.Provider value={window.location.pathname}>
          <main className="c-workshop-main"><App /></main>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    </SWRConfig>
  </LocaleProvider>,
);

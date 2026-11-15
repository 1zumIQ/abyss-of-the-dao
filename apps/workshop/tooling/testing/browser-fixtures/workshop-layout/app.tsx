import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactNode } from 'react';
import { BookOpen, ShieldCheck } from 'lucide-react';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MobileShell } from '@daoyuan/ui/mobile-shell';
import { AdministrationPage } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { LocalPreviewGraph } from '@daoyuan/previewer/ui/components/LocalPreviewGraph';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { workshopPreviewHeaderStats } from '@daoyuan/previewer/workshop/panel/presentation';
import { ReviewDiffCompact, type ReviewDiffCompactProps } from '@daoyuan/review/ui/client/ReviewDiffCompact';
import { ReviewStaleData } from '@daoyuan/review/ui/client/review-data-failure';
import { PublicationOperations } from '@daoyuan/review/ui/publication-operations';
import { messages as reviewDataMessages } from '@daoyuan/review/ui/data/messages';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { ReviewQueue } from '@daoyuan/review/ui/review-queue';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { ReviewFeedbackFixture, ReviewSubmissionFixture } from './review-submission';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import '@daoyuan/editor/authoring/ui/editor/release/release.css';
import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale: Locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
const view = window.location.pathname.slice(1);
const longPackageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79';
const longWorkTitle = '青云宗扩展：山门、剑冢与门下弟子全集合订版（含灵脉同步与宗门签到）';

function Shell({ workspace = false, children }: Readonly<{ workspace?: boolean; children: ReactNode }>) {
  const content = <main className="c-workshop-main" id="workshop-main-content">{children}</main>;
  return (
    <div className={`c-workshop-shell${workspace ? ' c-workshop-shell--workspace' : ''}`}>
      {parameters.has('shell') ? <MobileShell
        title="Snow v5.2.2"
        linkComponent={({ href, ...props }) => <a href={href} {...props} />}
        tabs={[
          { key: 'review', label: locale === 'zh' ? '管理' : 'Manage', icon: ShieldCheck, href: '#review', active: true },
          { key: 'wiki', label: 'WIKI', icon: BookOpen, href: '#wiki', standalone: true },
        ]}
      >{content}</MobileShell> : content}
    </div>
  );
}

function Publications() {
  const now = new Date().toISOString();
  return (
    <Shell>
      <ReviewPage lead="Review submitted content." title="Review queue">
        <PublicationOperations
          hasPreviousPage={false}
          onNextPage={null}
          onPreviousPage={() => undefined}
          operations={{
            items: [
              [`${longPackageId}.azure_cloud_sect`, longWorkTitle],
              ['mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example', 'Example'],
            ].map(([packageId, displayName], index) => ({
              operation: {
                releasePublicationId: `01890d57-02d8-7cc1-98a1-123456789a0${index}`,
                latestAttemptId: `01890d57-02d8-7cc1-98a1-123456789b0${index}`,
                packageId: packageId!,
                packageType: 'mod' as const,
                version: '1.0.3',
                status: 'running' as const,
                canRetry: false as const,
                failure: null,
                createdAt: now,
                updatedAt: now,
              },
              approval: {
                submissionId: `01890d57-02d8-7cc1-98a1-123456789c0${index}`,
                displayName: displayName!,
                publisher: {
                  publisherId: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79',
                  displayName: '青云宗门下弟子与山门剑冢合订本编纂组',
                  username: 'azure_cloud_sect_editors',
                },
                decidedAt: now,
                reviewer: { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' },
              },
            })),
            nextCursor: null,
          }}
          renderRetry={() => null}
        />
      </ReviewPage>
    </Shell>
  );
}

const diff: ReviewDiffCompactProps['diff'] = {
  isInitialRelease: false,
  baselinePackage: {
    type: 'mod',
    id: longPackageId,
    name: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79',
    version: '11.0.1',
    displayName: 'Snow',
    publisherId: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79',
  },
  currentPackage: {
    type: 'mod',
    id: longPackageId,
    name: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79',
    version: '11.1.1',
    displayName: 'Snow',
    publisherId: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79',
  },
  packageChanges: [],
  relationChanges: [],
  entryChanges: [],
  assetChanges: [],
  readmeChange: {
    path: 'README.md',
    kind: 'changed',
    beforeIndex: 0,
    afterIndex: 0,
    moved: false,
    contentChanged: true,
    beforeLineCount: 24,
    afterLineCount: 25,
    addedLineCount: 2,
    removedLineCount: 1,
    beforeByteLength: 1098,
    afterByteLength: 1125,
  },
  styleChanges: [{
    path: 'styles/a-very-long-stylesheet-name-for-the-character-card-theme.css',
    kind: 'changed',
    beforeIndex: 0,
    afterIndex: 1,
    moved: true,
    contentChanged: true,
    beforeLineCount: 1200,
    afterLineCount: 1315,
    addedLineCount: 140,
    removedLineCount: 25,
    beforeByteLength: 104_857,
    afterByteLength: 118_203,
  }],
  summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 2 },
  sections: {
    packageChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    relationChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    entryChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    entryFieldChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    valueChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    assetChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    styleChanges: { totalCount: 1, visibleCount: 1, truncated: false },
  },
};

/** The review desk and the editor's release workspace both embed the compact diff. */
function Diffs() {
  return (
    <Shell>
      <div className="l-container l-stack">
        <section aria-labelledby="review-diff-title" className="c-panel c-review-section">
          <div className="c-panel__head c-review-section__head">
            <h2 className="c-panel__title" id="review-diff-title">Review version diff</h2>
          </div>
          <div className="c-panel__body c-review-section__body">
            <ReviewDiffCompact diff={diff} />
          </div>
        </section>
        <div className="c-release">
          <div className="c-release__layout">
            <section aria-labelledby="release-diff-title" className="c-panel c-release-card c-release-diff">
              <div className="c-panel__head">
                <h3 className="c-panel__title" id="release-diff-title">Release version diff</h3>
              </div>
              <div className="c-panel__body c-release-diff__body">
                <div className="c-release-diff__content">
                  <ReviewDiffCompact diff={diff} />
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </Shell>
  );
}

function Ledger() {
  const t = (key: keyof typeof localPreviewMessages.en) => translate(localPreviewMessages, locale, key);
  const card = parameters.get('card') === 'loaded' ? { status: 'exact' as const, coreVersion: '5.2.0' } : null;
  return (
    <Shell workspace>
      <div className="l-container">
        <LocalPreviewGraph
          graph={{
            nodes: [],
            edges: [],
            unresolvedRelations: [],
            componentChoices: [],
            verdict: { status: 'no-verdict', verdict: null, reason: 'checking', diagnosticCodes: [] },
            summary: {
              nodeCount: 0, edgeCount: 0, addedNodes: 0, removedNodes: 0, changedNodes: 0,
              conflictNodes: 0, blockedNodes: 0, unresolvedRelations: 0, componentsToActivate: 0,
              rolePoolSwitches: 0, packagesToInstall: 0, componentsToDeactivate: 0, packagesToUninstall: 0,
            },
          }}
          headerStats={workshopPreviewHeaderStats(card, [], t)}
          overlay={{
            state: 'checking', ariaLive: 'polite', items: [], minimumConflict: null,
            highlightedNodeIds: [], highlightedEdgeIds: [], highlightedUnresolvedRelationIds: [],
          }}
          renderOverlay={false}
        />
      </div>
    </Shell>
  );
}

/** Both management pages wrap loaded content in the shared stale-data boundary. */
function ManagementPages() {
  return (
    <Shell>
      {view === 'review-desk' ? (
        <ReviewPage lead="Review submitted content." title="Review desk">
          <ReviewStaleData error={null} onRetry={() => undefined}>
            <ReviewQueue
              query={{ schemaVersion: 1, data: { packageType: 'all', lane: 'all', cursor: null, limit: 30 } }}
              queue={{
                allowedPackageTypes: ['mod', 'dlc'],
                lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 },
                items: [],
                nextCursor: null,
              }}
            />
          </ReviewStaleData>
        </ReviewPage>
      ) : (
        <AdministrationPage lead="Unlist or restore published MODs and DLC." section="packages" title="Works">
          <StaleData error={null} onRetry={() => undefined}>
            <div aria-label="Works search" className="c-toolbar" role="search">
              <input aria-label="Search works" type="search" />
            </div>
          </StaleData>
        </AdministrationPage>
      )}
    </Shell>
  );
}

const views: Readonly<Record<string, () => ReactNode>> = {
  'review-feedback': () => <Shell><ReviewFeedbackFixture /></Shell>,
  publications: Publications,
  diffs: Diffs,
  ledger: Ledger,
  'review-desk': ManagementPages,
  'review-submission': () => (
    <Shell>
      <ReviewPage
        lead={translate(reviewDataMessages, locale, "reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
        title="Snow v5.2.2"
      >
        <div className="c-review-detail l-stack l-stack--lg">
          <ReviewSubmissionFixture />
        </div>
      </ReviewPage>
    </Shell>
  ),
  works: ManagementPages,
};
const View = views[view] ?? Publications;

createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={createFixtureAppRouter('workshop-layout')}>
    <PathnameContext.Provider value={window.location.pathname}>
      <LocaleProvider initialLocale={locale}>
        <View />
      </LocaleProvider>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>,
);

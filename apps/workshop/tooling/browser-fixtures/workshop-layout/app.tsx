import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactNode } from 'react';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { AdministrationPage } from '@/modules/administration/ui/admin-page';
import { LocalPreviewGraph } from '@/modules/local-preview/ui/components/LocalPreviewGraph';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';
import { workshopPreviewHeaderStats } from '@/modules/local-preview/ui/panel/presentation';
import { ReviewDiffCompact, type ReviewDiffCompactProps } from '@/modules/review/ui/client/ReviewDiffCompact';
import { ReviewStaleData } from '@/modules/review/ui/client/review-data-failure';
import { PublicationOperations } from '@/modules/review/ui/publication-operations';
import { messages as reviewDataMessages } from '@/modules/review/ui/data/messages';
import { ReviewPage } from '@/modules/review/ui/review-page';
import { StaleData } from '@/modules/shell/ui/StaleData';
import { ReviewFeedbackFixture, ReviewSubmissionFixture } from './review-submission';

import { createFixtureAppRouter } from '../fixture-app-router';

import '@/modules/authoring/ui/editor/release/release.css';
import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale: Locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
const view = window.location.pathname.slice(1);
const longPackageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79';

function Shell({ workspace = false, children }: Readonly<{ workspace?: boolean; children: ReactNode }>) {
  return (
    <div className={`c-workshop-shell${workspace ? ' c-workshop-shell--workspace' : ''}`}>
      <main className="c-workshop-main" id="workshop-main-content">{children}</main>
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
            items: [longPackageId, 'mod:pub_current.example'].map((packageId, index) => ({
              releasePublicationId: `01890d57-02d8-7cc1-98a1-123456789a0${index}`,
              latestAttemptId: `01890d57-02d8-7cc1-98a1-123456789b0${index}`,
              packageId,
              packageType: 'mod' as const,
              version: '1.0.3',
              status: 'running' as const,
              canRetry: false,
              retryAvailableAt: null,
              failure: null,
              createdAt: now,
              updatedAt: now,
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
  const card = parameters.get('card') === 'loaded' ? { status: 'exact', coreVersion: '5.2.0' } : null;
  const state = { projection: { packages: [] }, card } as unknown as Parameters<typeof workshopPreviewHeaderStats>[0];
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
          headerStats={workshopPreviewHeaderStats(state, t)}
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
        <ReviewPage lead="Review submitted content." title="Review queue">
          <ReviewStaleData error={null} onRetry={() => undefined}>
            <nav aria-label="Review filters" className="c-segmented">
              <a aria-current="page" className="c-segmented__item" href="#all">All</a>
            </nav>
          </ReviewStaleData>
        </ReviewPage>
      ) : (
        <AdministrationPage lead="Unlist or restore published content." section="packages" title="Content management">
          <StaleData error={null} onRetry={() => undefined}>
            <form aria-label="Content filters" className="c-toolbar c-admin-filters">
              <button type="submit">Filter</button>
            </form>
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
  'content-management': ManagementPages,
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

import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactNode } from 'react';

import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { LocalPreviewGraph } from '@/modules/local-preview/ui/components/LocalPreviewGraph';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';
import { workshopPreviewHeaderStats } from '@/modules/local-preview/ui/panel/presentation';
import { PublicationOperations } from '@/modules/review/ui/publication-operations';
import { ReviewPage } from '@/modules/review/ui/review-page';

import { createFixtureAppRouter } from '../fixture-app-router';

import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale: Locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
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

const views: Readonly<Record<string, () => ReactNode>> = {
  publications: Publications,
  ledger: Ledger,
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

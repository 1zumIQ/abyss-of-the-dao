import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactNode } from 'react';

import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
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

const views: Readonly<Record<string, () => ReactNode>> = {
  publications: Publications,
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

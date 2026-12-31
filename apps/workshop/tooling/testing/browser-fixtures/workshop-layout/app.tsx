import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactNode } from 'react';
import { BookOpen, ShieldCheck } from 'lucide-react';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MobileShell } from '@daoyuan/ui/mobile-shell';
import { AdministrationPage } from '@daoyuan/workshop-administration/ui/admin-page';
import { ManagementLoading } from '@daoyuan/workshop-administration/ui/management-loading';
import { listReviewQueueQuerySchemaV1, WorkshopReviewProtocolSchemaVersion } from '@daoyuan/review/domain';
import { ReviewStaleData } from '@daoyuan/review/ui/client/review-data-failure';
import { PublicationOperations } from '@daoyuan/review/ui/publication-operations';
import { messages as reviewDataMessages } from '@daoyuan/review/ui/data/messages';
import { DeskTabs, DeskTypeFilter } from '@daoyuan/review/ui/desk-list';
import { reviewQueuePagePath } from '@daoyuan/review/ui/routes';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { ReviewQueue } from '@daoyuan/review/ui/review-queue';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { ReviewFeedbackFixture, ReviewSubmissionFixture } from './review-submission';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale: Locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
const view = window.location.pathname.slice(1);
const longPackageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79';
const longWorkTitle = '青云宗扩展：山门、剑冢与门下弟子全集合订版（含灵脉同步与宗门签到）';

/** Production always mounts the Workshop mobile shell, so phone controls in its dock exist here too. */
function Shell({ workspace = false, children }: Readonly<{ workspace?: boolean; children: ReactNode }>) {
  return (
    <div className={`c-workshop-shell${workspace ? ' c-workshop-shell--workspace' : ''}`}>
      <MobileShell
        appearance="bar"
        linkComponent={({ href, ...props }) => <a href={href} {...props} />}
        scrollToTop
        tabs={[
          { key: 'review', label: locale === 'zh' ? '管理' : 'Manage', icon: ShieldCheck, href: '#review', active: true },
          { key: 'wiki', label: 'WIKI', icon: BookOpen, href: '#wiki', standalone: true },
        ]}
        title="Snow v5.2.2"
      >
        <main className="c-workshop-main" id="workshop-main-content">{children}</main>
      </MobileShell>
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

const reviewQuery = listReviewQueueQuerySchemaV1.parse({ schemaVersion: WorkshopReviewProtocolSchemaVersion, data: {} });
const reviewLanes = { waiting: 0, overdue: 0, stale: 0, scripts: 0 };

/** Both management pages wrap loaded content in the shared stale-data boundary; `works-loading` shows the list skeleton. */
function ManagementPages() {
  return (
    <Shell>
      {view === 'review-desk' ? (
        <ReviewPage
          lead={translate(reviewDataMessages, locale, 'reviewqueuedatapage.reviewSubmittedContentAndValidationReportsApprovedContentIs')}
          title={translate(reviewDataMessages, locale, 'reviewqueuedatapage.reviewQueue')}
        >
          <DeskTabs
            filter={(
              <DeskTypeFilter
                allowedPackageTypes={['mod', 'dlc']}
                hrefFor={(packageType) => reviewQueuePagePath({
                  ...reviewQuery,
                  data: { ...reviewQuery.data, packageType },
                })}
                packageType={reviewQuery.data.packageType}
              />
            )}
            packageType={reviewQuery.data.packageType}
            view="waiting"
            waitingCount={reviewLanes.waiting}
          />
          <ReviewStaleData error={null} onRetry={() => undefined}>
            <ReviewQueue
              query={reviewQuery}
              queue={{
                allowedPackageTypes: ['mod', 'dlc'],
                lanes: reviewLanes,
                items: [],
                unavailable: [],
                nextCursor: null,
              }}
            />
          </ReviewStaleData>
        </ReviewPage>
      ) : view === 'works-loading' ? (
        <AdministrationPage lead="Unlist or restore published MODs and DLC." section="packages" title="Works">
          <ManagementLoading description="Loading published works and their listing status." title="Loading works" />
        </AdministrationPage>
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
  'review-desk': ManagementPages,
  'review-submission': () => <Shell><ReviewSubmissionFixture /></Shell>,
  works: ManagementPages,
  'works-loading': ManagementPages,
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

import { useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { BrowserAuthFacade, BrowserAuthSessionResult, BrowserAuthSnapshot } from '@daoyuan/auth/browser';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { defineMessages, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';

/* oxlint-disable daoyuan-boundaries/path-imports -- This isolated visual fixture renders the actual route leaves, which have no production module exports. */
import GlobalError from '@/app/global-error';
import WorkshopError from '@/app/workshop/[locale]/(site)/error';
import DashboardError from '@/app/workshop/[locale]/(site)/(private)/dashboard/error';
import DraftError from '@/app/workshop/[locale]/(site)/(private)/drafts/error';
import ReviewError from '@/app/workshop/[locale]/(site)/(private)/review/error';
import AdministrationError from '@/app/workshop/[locale]/(site)/(private)/admin/error';
import ConfigurationError from '@/app/workshop/[locale]/(site)/(consumer)/configurations/error';
import CreateError from '@/app/workshop/[locale]/(site)/(private)/create/error';
import EmbedError from '@/app/workshop/[locale]/(embed)/embed/packages/[packageId]/releases/[version]/entries/[entryId]/error';
import EmbedNotFound from '@/app/workshop/[locale]/(embed)/embed/packages/[packageId]/releases/[version]/entries/[entryId]/not-found';
import WorkshopNotFound from '@/app/workshop/_components/WorkshopNotFound';
/* oxlint-enable daoyuan-boundaries/path-imports */
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { ConsumerMissingContent } from '@/modules/registry/ui/client/ConsumerMissingContent';
import type { WorkshopRegistrySnapshotFailureReason } from '@/modules/registry/client';
import { ReviewDataFailure } from '@/modules/review/ui/client/review-data-failure';
import { ReviewInlineDataState } from '@/modules/review/ui/client/inline-data-state';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { cases } from './cases';
import { fixtureFailureId } from './route-failure-stub';

const parameters = new URLSearchParams(window.location.search);
const selectedCase = cases.find((item) => item.id === parameters.get('case')) ?? cases[0];
const locale: Locale = parameters.get('locale') === 'en' ? 'en' : 'zh';
const theme = parameters.get('theme') === 'light' ? 'light' : 'dark';
const stylesheetHref = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.href;
setClientLocale(locale);
document.documentElement.dataset.theme = theme;

const fixtureError = new Error('Fixture render exception');
const fixtureMessages = defineMessages({
  en: { retainedInput: 'Retained form content (sample)', save: 'Save (sample)' },
  zh: { retainedInput: '保留的表单内容（示例）', save: '保存（示例）' },
});
let retries = 0;
function retry(): void {
  retries += 1;
  const status = document.getElementById('error-fixture-status');
  if (status) status.textContent = `Fixture action count: ${retries}`;
}

function FixtureStatus() {
  return <output id="error-fixture-status" className="error-fixture-status" aria-label="Fixture actions" aria-live="polite">Fixture action count: {retries}</output>;
}

// The provider's existing injection seam keeps authentication examples offline.
function createAuthFacade(): BrowserAuthFacade {
  const status: BrowserAuthSnapshot['status'] = selectedCase.id === 'auth-mismatch' ? 'authenticated'
    : selectedCase.id === 'auth-unavailable' ? 'error'
      : selectedCase.id === 'auth-checking' ? 'loading' : 'unauthenticated';
  const session = {
    authenticated: true as const,
    profile: { username: 'fixture', displayName: 'Fixture user', avatarUrl: null },
    sessionKey: 'fixture_auth_session_key_1234',
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
  const snapshot: BrowserAuthSnapshot = {
    status, sessionRevision: 1, consumerAuthorizations: [], flow: { generation: 0, phase: 'idle' },
    ...(status === 'authenticated' ? { session } : {}),
  };
  const loadSession = async (): Promise<BrowserAuthSessionResult> => status === 'authenticated'
    ? { kind: 'authenticated', session }
    : { kind: 'unauthenticated', reason: 'cookie-missing' };
  return {
    start() {}, stop() {}, setSurface() {},
    subscribe: () => () => {}, subscribeSessionChanges: () => () => {}, subscribeLoginResults: () => () => {},
    getSnapshot: () => snapshot,
    loadSession, requireSession: loadSession,
    requireConsumer: async () => ({ kind: 'unauthenticated', reason: 'cookie-missing' }),
    startLogin: retry, continueLogin: retry, cancelLogin() {},
    fetchConsumer: async () => new Response(null, { status: 401 }),
    openTopLevelWorkshop: () => false, expireSession() {}, logout: async () => ({ kind: 'success' }),
  };
}

function dataError(kind: string): Error {
  switch (kind) {
    case 'network': return new WorkshopDataError('network', 'Fixture network failure', null, null, null, fixtureFailureId);
    case 'rate-limited': return new WorkshopDataError('http', 'Fixture rate limit', 429, 'RATE_LIMITED', 1000, fixtureFailureId);
    case 'contract': return new WorkshopDataError('decode', 'Fixture response decoding failure', 200, null, null, fixtureFailureId);
    case 'unavailable': return new WorkshopDataError('http', 'Fixture unavailable service', 503, 'UNAVAILABLE', null, fixtureFailureId);
    case 'not-found': return new WorkshopDataError('http', 'Fixture missing data', 404, 'NOT_FOUND', null, fixtureFailureId);
    case 'forbidden': return new WorkshopDataError('http', 'Fixture permission failure', 403, 'FORBIDDEN', null, fixtureFailureId);
    case 'authentication': return new WorkshopDataError('http', 'Fixture sign-in failure', 401, 'UNAUTHENTICATED', null, fixtureFailureId);
    default: return new Error('Fixture unexpected data failure');
  }
}

const registryReasons: Record<string, WorkshopRegistrySnapshotFailureReason> = {
  connectivity: 'INDEX_SOURCE_UNAVAILABLE', freshness: 'DESCRIPTOR_EXPIRED',
  integrity: 'INDEX_INTEGRITY_INVALID', trust: 'DESCRIPTOR_SIGNATURE_INVALID',
  compatibility: 'CRYPTO_ALGORITHM_UNSUPPORTED', runtime: 'CRYPTO_OPERATION_FAILED', unknown: 'UNKNOWN',
};

function SelectedError() {
  const id = selectedCase.id;
  const t = useTranslations(fixtureMessages);
  switch (id) {
    case 'route-site': return <WorkshopError error={fixtureError} unstable_retry={retry} />;
    case 'route-dashboard': return <DashboardError error={fixtureError} reset={retry} />;
    case 'route-drafts': return <DraftError error={fixtureError} reset={retry} />;
    case 'route-review': return <ReviewError error={fixtureError} reset={retry} />;
    case 'route-admin': return <AdministrationError error={fixtureError} reset={retry} />;
    case 'route-configurations': return <ConfigurationError error={fixtureError} reset={retry} />;
    case 'route-create': return <CreateError error={fixtureError} reset={retry} />;
    case 'embed-error': return <EmbedError error={fixtureError} unstable_retry={retry} />;
    case 'embed-not-found': return <EmbedNotFound />;
    case 'not-found': return <WorkshopNotFound />;
    case 'consumer-not-found': return <ConsumerMissingContent />;
    case 'review-inline-section':
    case 'review-inline-publication': return <div className="error-fixture-partial"><ReviewInlineDataState error={fixtureError} kind={id === 'review-inline-section' ? 'section' : 'publication'} onRetry={retry} /></div>;
    case 'stale-data': return <div className="error-fixture-partial"><StaleData error={dataError('unavailable')} onRetry={retry}>
      <section className="c-panel"><div className="c-panel__body"><label htmlFor="fixture-retained-input">{t('retainedInput')}</label><input className="c-input" id="fixture-retained-input" defaultValue="Fixture draft input" /><Button type="button">{t('save')}</Button></div></section>
    </StaleData></div>;
    default:
      if (id.startsWith('registry-')) return <ConsumerMissingContent unavailable failureReason={registryReasons[id.slice(9)]} failureId={fixtureFailureId} onRetry={retry} />;
      return <ReviewDataFailure error={dataError(id.startsWith('auth-') ? 'authentication' : id.slice(5))} onRetry={retry} returnTo="/workshop/review" />;
  }
}

function Providers({ children }: { children: ReactNode }) {
  return <LocaleProvider initialLocale={locale}><WorkshopBrowserAuthProvider createFacade={createAuthFacade}>{children}</WorkshopBrowserAuthProvider></LocaleProvider>;
}

function App() {
  useEffect(() => {
    // Keep navigation examples in the fixture; all real production actions remain local.
    function interceptLink(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest('a[href]')) {
        event.preventDefault();
        retry();
      }
    }
    document.addEventListener('click', interceptLink, true);
    return () => document.removeEventListener('click', interceptLink, true);
  }, []);
  return <Providers><SelectedError /><FixtureStatus /></Providers>;
}

function GlobalDocumentFixture() {
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = stylesheetHref;
    document.head.appendChild(stylesheet);
    const status = document.createElement('output');
    status.id = 'error-fixture-status';
    status.className = 'error-fixture-status';
    status.setAttribute('aria-label', 'Fixture actions');
    status.setAttribute('aria-live', 'polite');
    status.textContent = `Fixture action count: ${retries}`;
    document.body.appendChild(status);
    return () => { stylesheet.remove(); status.remove(); };
  }, []);
  return <GlobalError error={fixtureError} reset={retry} />;
}

if (selectedCase.id === 'global') {
  createRoot(document).render(<GlobalDocumentFixture />);
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
/* oxlint-disable daoyuan-boundaries/path-imports -- This isolated fixture renders actual route boundaries without adding production exports. */
import GlobalError from '@/app/global-error';
import ShareError from '@/app/[locale]/(route-modal)/share/error';
import EmbedError from '@/app/[locale]/embed/error';
import PageNotFound from '@/app/[locale]/not-found';
import VersionNotFound from '@/app/[locale]/[version]/not-found';
import CharacterNotFound from '@/app/[locale]/[version]/characters/[name]/not-found';
import ShareNotFound from '@/app/[locale]/(route-modal)/share/not-found';
import EmbedNotFound from '@/app/[locale]/embed/not-found';
import { LoreSearchResultsPage } from '@daoyuan/catalog-lore/views/LoreDirectoryPages';
/* oxlint-enable daoyuan-boundaries/path-imports */
// Isolated browser fixtures render the owning leaves without adding runtime entries.
// oxlint-disable-next-line daoyuan-boundaries/path-imports
import { GalleryResultsState } from '@/modules/catalog/gallery/ui/StateViews';
import { ModalCharacterRouteView } from '@daoyuan/catalog-modal/views/character/ModalCharacterRouteView';
import { ModalInteractionProvider } from '@daoyuan/catalog-modal/client/ModalInteractionProvider';
import { WikiCatalogDataError } from '@daoyuan/catalog-data/client';
import { publicWikiRoute } from '@daoyuan/wiki-ui/routing/public-route';
import { cases, type WikiErrorCaseId } from './cases';

const parameters = new URLSearchParams(window.location.search);
const locale = parameters.get('locale') === 'en' ? 'en' : 'zh';
const selectedCase = cases.find(({ id }) => id === parameters.get('case')) ?? cases[0];
document.documentElement.dataset.theme = parameters.get('theme') === 'light' ? 'light' : 'dark';
document.title = `${selectedCase.label} · Wiki error page fixture`;
setClientLocale(locale);

const fixtureError = new Error('Wiki error page preview');
const digest = 'a'.repeat(64);
const identity = {
  sourceVersion: DEFAULT_VERSION_KEY,
  revision: `sha256:${digest}` as const,
};
const characterAsset = {
  pathname: `/_daoyuan/catalog-modal/${DEFAULT_VERSION_KEY}/characters/2.${digest}.json`,
  identity,
};
const linksAsset = {
  pathname: `/_daoyuan/catalog-modal/${DEFAULT_VERSION_KEY}/links.${digest}.json`,
  identity,
};
const modalAssetFailure = new WikiCatalogDataError('http', 'Preview asset unavailable', 503);
const modalCache = new Map([
  [characterAsset.pathname, { error: modalAssetFailure }],
  [linksAsset.pathname, { error: modalAssetFailure }],
]);
const modalConfiguration = {
  provider: () => modalCache,
  revalidateOnMount: false,
  shouldRetryOnError: false,
  isPaused: () => true,
};

function CharacterModalFailure() {
  return (
    <SWRConfig value={modalConfiguration}>
      <ModalInteractionProvider initialState={{
        suppressDisplayPathSync: true,
        closeToPath: publicWikiRoute('/'),
        closeStrategy: 'replace',
      }}>
        <ModalCharacterRouteView
          version={DEFAULT_VERSION_KEY}
          data={{
            kind: 'found',
            canonicalName: 'Preview character',
            characterAsset,
            linksAsset,
          }}
        />
      </ModalInteractionProvider>
    </SWRConfig>
  );
}

function renderCase(id: WikiErrorCaseId, reportAction: (action: string) => void): ReactNode {
  const retry = () => reportAction('Retry');
  const reload = () => reportAction('Refresh page');

  switch (id) {
    case 'wiki-global':
      return null;
    case 'wiki-share-error':
      return <ShareError error={fixtureError} unstable_retry={retry} />;
    case 'wiki-embed-error':
      return <EmbedError error={fixtureError} unstable_retry={retry} />;
    case 'wiki-page-not-found':
      return <PageNotFound />;
    case 'wiki-version-not-found':
      return <VersionNotFound />;
    case 'wiki-character-not-found':
      return <CharacterNotFound />;
    case 'wiki-share-not-found':
      return <ShareNotFound />;
    case 'wiki-embed-not-found':
      return <EmbedNotFound />;
    case 'wiki-character-search-retry':
    case 'wiki-character-search-refresh':
      return (
        <main className="l-app-shell">
          <GalleryResultsState
            state="error"
            recoverable={id === 'wiki-character-search-retry'}
            onRetry={retry}
            onReload={reload}
          />
        </main>
      );
    case 'wiki-lore-search-retry':
    case 'wiki-lore-search-refresh':
      return (
        <main className="l-app-shell c-character-detail c-lore-page">
          <section className="c-character-detail__reader-panel c-lore-page__reader">
            <LoreSearchResultsPage
              version={DEFAULT_VERSION_KEY}
              entries={[]}
              totalCount={0}
              query="preview"
              state="error"
              isUpdating={false}
              errorRecoverable={id === 'wiki-lore-search-retry'}
              isRetrying={false}
              onRetry={retry}
              onReload={reload}
            />
          </section>
        </main>
      );
    case 'wiki-character-modal-error':
      return <CharacterModalFailure />;
  }
}

function Fixture() {
  const [lastAction, setLastAction] = useState('');

  useEffect(() => {
    function handleFixtureAction(event: Event) {
      if (event instanceof CustomEvent && typeof event.detail === 'string') {
        setLastAction(`Preview action: ${event.detail}`);
      }
    }
    window.addEventListener('fixture-action', handleFixtureAction);
    return () => window.removeEventListener('fixture-action', handleFixtureAction);
  }, []);

  function reportAction(action: string) {
    setLastAction(`Preview action: ${action}`);
  }

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    const action = event.target.closest('a, button');
    if (!action) return;
    if (action instanceof HTMLAnchorElement) event.preventDefault();
    reportAction(action.getAttribute('aria-label') ?? action.textContent?.trim() ?? 'Action');
  }

  return (
    <LocaleProvider initialLocale={locale}>
      <div onClickCapture={handleClick}>
        {renderCase(selectedCase.id, reportAction)}
      </div>
      {lastAction ? (
        <output
          role="status"
          style={{
            position: 'fixed',
            insetInlineEnd: '1rem',
            insetBlockEnd: '1rem',
            zIndex: 10000,
            padding: '0.5rem 0.75rem',
            border: '1px solid var(--line)',
            borderRadius: '0.5rem',
            background: 'var(--panel)',
            color: 'var(--text)',
            fontSize: '0.75rem',
          }}
        >
          {lastAction}
        </output>
      ) : null}
    </LocaleProvider>
  );
}

// The root error component owns <html>, so it replaces the whole fixture document.
function GlobalDocumentFixture() {
  const stylesheetHref = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.href;
  useEffect(() => {
    document.documentElement.dataset.theme = parameters.get('theme') === 'light' ? 'light' : 'dark';
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = stylesheetHref;
    document.head.appendChild(stylesheet);
    return () => stylesheet.remove();
  }, [stylesheetHref]);
  return <GlobalError error={fixtureError} reset={() => undefined} />;
}

if (selectedCase.id === 'wiki-global') {
  createRoot(document).render(<GlobalDocumentFixture />);
} else {
  createRoot(document.getElementById('root')!).render(<Fixture />);
}

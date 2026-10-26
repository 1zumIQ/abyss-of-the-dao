import { useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';

import { setClientLocale } from '@daoyuan/i18n/browser';
import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { PublicDirectorySort } from '@/modules/registry/domain/directory-sort';
// oxlint-disable-next-line daoyuan-boundaries/path-imports -- Isolated geometry fixture exercises the control without the directory's data providers.
import { DirectoryScopeFilters } from '@/modules/registry/ui/client/directory/DirectoryScopeFilters';
// oxlint-disable-next-line daoyuan-boundaries/path-imports -- Isolated geometry fixture exercises the control without the directory's data providers.
import { DirectorySortControl } from '@/modules/registry/ui/client/directory/DirectorySortControl';
import { ReviewDecisionForm } from '@/modules/review/ui/client/decision-form';
import { MarkdownViewTabs, type MarkdownView } from '@/modules/shell/ui/MarkdownViewTabs';

import '@/modules/registry/ui/registry.css';
// oxlint-disable-next-line daoyuan-boundaries/path-imports -- Load the owning decision stylesheet without composing the review page and its navigation.
import '@/modules/review/ui/review.css';
import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale: Locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
const rootSize = Number(parameters.get('root'));
if (rootSize > 0) document.documentElement.style.fontSize = `${rootSize}px`;

function App() {
  const [sort, setSort] = useState<PublicDirectorySort>('latest');
  const [view, setView] = useState<MarkdownView>('source');
  const [scope, setScope] = useState<'all' | 'installed'>('all');
  const [installedScope, setInstalledScope] = useState<'all' | 'updatable'>('all');
  const [width, setWidth] = useState(22);
  return (
    <main className="fixture" style={{ '--fixture-width': `${width}rem` } as CSSProperties}>
      <header className="fixture__header">
        <h1>Segmented control geometry</h1>
        <nav aria-label="Fixture settings">
          <a href="?locale=en">English</a>
          <a href="?locale=zh">Chinese</a>
          <a href={`?locale=${locale}&root=20`}>20px root</a>
        </nav>
        <label className="fixture__setting">
          Sample width: {width}rem
          <input type="range" aria-label="Sample width" min="12" max="30" step="0.5" value={width} onChange={(event) => setWidth(Number(event.target.value))} />
        </label>
      </header>

      <section className="fixture__card" aria-labelledby="review-title" id="review-sample">
        <h2 id="review-title">Review decision · wrapping labels</h2>
        <p className="fixture__hint">Real form, submissions disabled. Narrow the sample to wrap one label and compare tab heights.</p>
        <div className="fixture__stage">
          <ReviewDecisionForm
            disabled
            locatorOptions={{ entries: [], assets: [], styles: [], relations: { dependency: [], conflict: [] } }}
            mutationToken={`review_cas_v1_${'a'.repeat(43)}`}
            submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
            targetLabel="Local geometry fixture"
            variant="flat"
          />
        </div>
      </section>
      <section className="fixture__card" aria-labelledby="icon-title" id="icon-sample">
        <h2 id="icon-title">Icon sort · standalone</h2>
        <div className="fixture__stage"><DirectorySortControl sort={sort} onSortChange={setSort} /></div>
      </section>
      <section className="fixture__card" aria-labelledby="menu-title" id="menu-sample">
        <h2 id="menu-title">Icon sort · mobile menu</h2>
        <div className="fixture__stage c-mobile-menu__custom"><DirectorySortControl mobile sort={sort} onSortChange={setSort} /></div>
        <p className="fixture__hint">The menu variant is visible at mobile widths, matching its production media query.</p>
      </section>
      <section className="fixture__card" aria-labelledby="text-title" id="text-sample">
        <h2 id="text-title">Text tabs · Markdown view</h2>
        <div className="fixture__stage"><MarkdownViewTabs label="Markdown view" value={view} onChange={setView} /></div>
      </section>
      <section className="fixture__card" aria-labelledby="scope-title" id="scope-sample">
        <h2 id="scope-title">Directory scope · nested selection</h2>
        <div className="fixture__stage"><DirectoryScopeFilters compact scope={scope} onScopeChange={setScope} installedScope={installedScope} onInstalledScopeChange={setInstalledScope} /></div>
      </section>
    </main>
  );
}

const frameWidth = Number(parameters.get('viewport'));
const framedUrl = new URL(window.location.href);
framedUrl.searchParams.delete('viewport');
createRoot(document.getElementById('root')!).render(
  Number.isFinite(frameWidth) && frameWidth > 0 ? (
    <main className="fixture-frame">
      <h1>Mobile viewport · {frameWidth}px</h1>
      <iframe
        title={`Segmented controls at ${frameWidth}px viewport`}
        src={framedUrl.href}
        style={{ width: `${frameWidth}px` }}
      />
    </main>
  ) : <LocaleProvider initialLocale={locale}><App /></LocaleProvider>,
);

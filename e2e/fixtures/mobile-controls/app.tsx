import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';
import { DirectoryScopeFilters } from '@daoyuan/registry/ui/client/directory/DirectoryScopeFilters';
import { DirectorySortControl } from '@daoyuan/registry/ui/client/directory/DirectorySortControl';
import { MarkdownViewTabs, type MarkdownView } from '@daoyuan/ui/markdown-view-tabs';
import {
  MobileShell,
  MobileShellChrome,
  MobileShellFilterMenuActions,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import '@daoyuan/registry/ui/registry.css';
import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function Sample() {
  const [scope, setScope] = useState<'all' | 'installed' | 'favorited'>('all');
  const [installedScope, setInstalledScope] = useState<'all' | 'updatable'>('all');
  const [sort, setSort] = useState<PublicDirectorySort>('random');
  const [light, setLight] = useState(false);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<MarkdownView>('source');

  const menu = useMemo(() => ({
    label: 'Workshop controls',
    items: [
      {
        kind: 'custom' as const,
        key: 'scope',
        content: <DirectoryScopeFilters compact scope={scope} onScopeChange={setScope} installedScope={installedScope} onInstalledScopeChange={setInstalledScope} />,
      },
      {
        kind: 'custom' as const,
        key: 'sort',
        content: <DirectorySortControl mobile sort={sort} onSortChange={setSort} />,
      },
      {
        kind: 'custom' as const,
        key: 'filters',
        content: <MobileShellFilterMenuActions activeFilterCount={2} onOpenFilters={() => {}} onResetFilters={() => {}} />,
      },
    ],
  }), [scope, installedScope, sort]);
  const footer = useMemo<readonly MobileShellMenuItem[]>(() => [
    { kind: 'action', key: 'notifications', label: locale === 'zh' ? '通知' : 'Notifications' },
    { kind: 'toggle', key: 'theme', label: locale === 'zh' ? '亮色模式' : 'Light mode', checked: light, onCheckedChange: setLight },
    { kind: 'action', key: 'settings', label: locale === 'zh' ? '设置' : 'Settings' },
  ], [light]);
  const search = useMemo(() => ({ label: 'Search', value: query, onValueChange: setQuery }), [query]);

  return (
    <MobileShell title="Workshop" tabs={[]} menuFooterItems={footer} linkComponent={Link}>
      <MobileShellChrome menu={menu} search={search} />
      <main className="fixture-sample">
        <h2>Mobile navigation controls</h2>
        <p>Open the menu to compare the real controls at the shared 40px size.</p>
        <section aria-label="Text segment sample">
          <MarkdownViewTabs label="Text view" value={view} onChange={setView} />
        </section>
      </main>
    </MobileShell>
  );
}

function Preview() {
  return (
    <main className="fixture-preview">
      <header><h1>Mobile navigation · 40px</h1><p>Shared size token · real Wiki and Workshop controls</p></header>
      <div className="fixture-preview__frames">
        {['workshop', 'wiki'].map((app) => (
          <section key={app}>
            <h2>{app === 'wiki' ? 'Wiki' : 'Workshop'}</h2>
            <iframe title={`${app} mobile controls`} src={`${app === 'wiki' ? parameters.get('wiki') : ''}/?locale=${locale}`} />
          </section>
        ))}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={locale}>{parameters.has('preview') ? <Preview /> : <Sample />}</LocaleProvider>,
);

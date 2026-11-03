import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bell, Settings, Sun } from 'lucide-react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MarkdownViewTabs, type MarkdownView } from '@daoyuan/ui/markdown-view-tabs';
import { MobileShell, MobileShellChrome, MobileShellFilterMenuActions, type MobileShellLinkComponentProps, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { SortModeControl } from '@/features/gallery/components/FilterPanel';
import { FavoritesOnlyButton, PortraitVariantButton, SpecialPortraitButton } from '@/features/gallery/components/GalleryQuickToggles';
import type { GalleryOrderMode } from '@/features/gallery/gallery';

const locale = new URLSearchParams(window.location.search).get('locale') === 'zh' ? 'zh' : 'en';
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function App() {
  const [female, setFemale] = useState(false);
  const [special, setSpecial] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const [order, setOrder] = useState<GalleryOrderMode>('discovery');
  const [light, setLight] = useState(false);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<MarkdownView>('source');
  const menu = useMemo(() => ({
    label: 'Wiki controls',
    items: [
      { kind: 'custom' as const, key: 'quick-toggles', content: (
        <div className="c-gallery-mobile-menu__quick-toggles" role="group" aria-label="Character quick options">
          <PortraitVariantButton id="fixture-female" active={female} onActiveChange={setFemale} disabled={false} />
          <SpecialPortraitButton id="fixture-special" active={special} onActiveChange={setSpecial} disabled={false} />
          <FavoritesOnlyButton id="fixture-favorites" favoritesOnly={favorites} onFavoritesOnlyChange={setFavorites} />
        </div>
      ) },
      { kind: 'custom' as const, key: 'sort', content: <SortModeControl mode={order} rankingState="ready" onModeChange={setOrder} /> },
      { kind: 'custom' as const, key: 'filters', content: <MobileShellFilterMenuActions activeFilterCount={2} onOpenFilters={() => {}} onResetFilters={() => {}} /> },
    ],
  }), [female, special, favorites, order]);
  const footer = useMemo<readonly MobileShellMenuItem[]>(() => [
    { kind: 'action', key: 'notifications', label: locale === 'zh' ? '通知' : 'Notifications', icon: Bell },
    { kind: 'toggle', key: 'theme', label: locale === 'zh' ? '亮色模式' : 'Light mode', icon: Sun, checked: light, onCheckedChange: setLight },
    { kind: 'action', key: 'settings', label: locale === 'zh' ? '设置' : 'Settings', icon: Settings },
  ], [light]);
  const search = useMemo(() => ({ label: 'Search', value: query, onValueChange: setQuery }), [query]);
  return (
    <MobileShell title="Wiki" tabs={[]} menuFooterItems={footer} linkComponent={Link}>
      <MobileShellChrome menu={menu} search={search} />
      <main style={{ padding: '5rem 1rem' }}>
        <h2>Mobile navigation controls</h2>
        <p>Open the menu to compare the real controls at the shared 40px size.</p>
        <MarkdownViewTabs label="Text view" value={view} onChange={setView} />
      </main>
    </MobileShell>
  );
}

createRoot(document.getElementById('root')!).render(<LocaleProvider initialLocale={locale}><App /></LocaleProvider>);

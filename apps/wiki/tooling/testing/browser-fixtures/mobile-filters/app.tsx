import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { LocaleProvider, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/features/gallery/components/messages';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { MobileShell, MobileShellChrome, MobileShellFilterMenuActions, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { Button } from '@daoyuan/ui/button';
import { GalleryFilterSheet } from '@/features/gallery/components/FilterPanel';
import { useBuiltinFilterGroups } from '@/features/gallery/components/builtin-filter-groups.testing';
import { LoreMobileControls } from '@/features/lore/LoreDirectory';
import { builtinLoreSource } from '@/features/lore/lore-source';

function Link({ href, ...props }: MobileShellLinkComponentProps) { return <a href={href} {...props} />; }
const parameters = new URLSearchParams(window.location.search);
const groups = LORE_CATEGORIES.map((category, index) => ({
  category, count: 20,
  entries: Array.from({ length: 20 }, (_, entry) => ({
    id: index * 20 + entry + 1, category, keys: [], title: `${category} · ${entry === 19 ? 'Moon' : 'Entry'} ${entry + 1}`,
  })),
}));

function Gallery() {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const focus = useRef<(() => void) | null>(null);
  const { groups, activeFilterCount, reset } = useBuiltinFilterGroups();
  return <>
    <MobileShellChrome title={t('characterFilters')} menu={{ label: t('characterFilters'), items: [{
      kind: 'custom', key: 'filters', content: <MobileShellFilterMenuActions
        activeFilterCount={activeFilterCount}
        resetDisabled={activeFilterCount === 0}
        onOpenFilters={(returnFocus) => { focus.current = returnFocus; setOpen(true); }}
        onResetFilters={reset}
      />,
    }] }} />
    <GalleryFilterSheet open={open} onOpenChange={setOpen} resultCount={286} totalCount={286}
      onCloseAutoFocus={(event) => { event.preventDefault(); focus.current?.(); }}
      canReset={activeFilterCount > 0} onReset={reset}
      groups={groups}
    />
  </>;
}

function Lore() {
  const [query, onQueryChange] = useState('');
  return <LoreMobileControls source={builtinLoreSource('v53')} currentRoute={{}} query={query} onQueryChange={onQueryChange} filteredGroups={groups} />;
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={parameters.get('locale') === 'zh' ? 'zh' : 'en'}>
    <AppRouterContext.Provider value={createFixtureAppRouter('mobile-filters')}>
      <PathnameContext.Provider value="/v53/lore">
        <MobileShell title="Wiki" brand="DaoYuan" linkComponent={Link} tabs={[]}>
          {parameters.get('view') === 'lore' ? <Lore /> : <Gallery />}
          <main><Button>Browse the catalog</Button></main>
        </MobileShell>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </LocaleProvider>,
);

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
import { builtinLoreSource, loreIndexHref, type LoreListGroup, type LoreSource } from '@/features/lore/lore-source';

function Link({ href, ...props }: MobileShellLinkComponentProps) { return <a href={href} {...props} />; }
const parameters = new URLSearchParams(window.location.search);

function loreDirectory(category: string | null): { source: LoreSource; filteredGroups: LoreListGroup[] } {
  if (category) {
    const sourcePackage = { packageId: 'dlc:daoyuan.example', title: 'Example' };
    const entry = { id: 'workshop:0198c0de-0000-7000-8000-000000000001', packageId: sourcePackage.packageId, title: 'Moon', category, keys: [] };
    return { source: { kind: 'workshop', packages: [sourcePackage] }, filteredGroups: [{ category, count: 1, entries: [entry] }] };
  }
  return {
    source: builtinLoreSource('v53'),
    filteredGroups: LORE_CATEGORIES.map((category, index) => ({
      category, count: 20,
      entries: Array.from({ length: 20 }, (_, entry) => ({
        id: index * 20 + entry + 1, category, keys: [], title: `${category} · ${entry === 19 ? 'Moon' : 'Entry'} ${entry + 1}`,
      })),
    })),
  };
}

const directory = loreDirectory(parameters.get('workshopCategory'));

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
  return <LoreMobileControls {...directory} currentRoute={{}} query={query} onQueryChange={onQueryChange} />;
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={parameters.get('locale') === 'zh' ? 'zh' : 'en'}>
    <AppRouterContext.Provider value={createFixtureAppRouter('mobile-filters')}>
      <PathnameContext.Provider value={loreIndexHref(directory.source)}>
        <MobileShell title="Wiki" brand="DaoYuan" linkComponent={Link} tabs={[]}>
          {parameters.get('view') === 'lore' ? <Lore /> : <Gallery />}
          <main><Button>Browse the catalog</Button></main>
        </MobileShell>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </LocaleProvider>,
);

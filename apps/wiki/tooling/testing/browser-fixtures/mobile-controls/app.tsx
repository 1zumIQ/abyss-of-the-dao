import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { ArrowUpRight, Bell, BookOpen, History, Menu, Moon, Settings, Sparkles, Store, Sun, Trophy, Users } from 'lucide-react';
import { defineMessages } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider, useTranslations } from '@daoyuan/i18n/react';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { chromeMessages } from '@/app/composition/chrome-messages';
import { MarkdownViewTabs, type MarkdownView } from '@daoyuan/ui/markdown-view-tabs';
import { MobileShell, MobileShellChrome, MobileShellFilterMenuActions, type MobileShellLinkComponentProps, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { SortModeControl } from '@/features/gallery/components/FilterPanel';
import { VersionControl } from '@/features/gallery/components/VersionControl';
import { VersionMenuGroup } from '@/shared/shell/VersionSelect';
import { ModalVersionSelect } from '@/features/modal/character/ModalVersionSelect';
import { PUBLISHED_VERSION_KEYS, VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import { FavoritesOnlyButton, PortraitVariantButton, SpecialPortraitButton } from '@/features/gallery/components/GalleryQuickToggles';
import type { BuiltinGalleryCharacter, GalleryOrderMode } from '@/features/gallery/gallery';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { ModalFrame } from '@daoyuan/modal/frame';
import { MOBILE_MODAL_QUERY } from '@daoyuan/modal/layout';
import { CharacterDetailContent } from '@/features/modal/character/CharacterDetailContent';
import { characterEntryBodySource, type CharacterEntry } from '@/features/modal/character/character-entry';
import { renderMarkdownBody } from '@/shared/terms/render-markdown-body';
import { CharacterCard } from '@/features/gallery/components/CharacterCard';

const parameters = new URLSearchParams(window.location.search);
const locale = parameters.get('locale') === 'zh' ? 'zh' : 'en';
const topbarPreview = parameters.has('topbar');
const [oldestVersion, , initialDetailVersion] = PUBLISHED_VERSION_KEYS;
const detailVersionsWithEntry = [oldestVersion, initialDetailVersion] as const;
setClientLocale(locale);
document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';

const previewMessages = defineMessages({
  en: {
    title: 'Desktop topbar · version selection',
    description: 'Open the version beside Characters, then expand Older versions. A chosen older release stays in the compact list.',
    details: 'Character detail version',
    current: 'Gallery version: {version}',
    notifications: 'Notifications',
    mobile: 'Open mobile controls fixture',
    theme: 'Toggle theme',
  },
  zh: {
    title: '桌面顶栏 · 版本选择',
    description: '点击「人物」旁的版本号，再展开「历史版本」。选中的旧版本会保留在收起后的列表中。',
    details: '人物详情版本',
    current: '图鉴版本：{version}',
    notifications: '通知',
    mobile: '打开手机菜单 fixture',
    theme: '切换主题',
  },
});

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function CharacterCardsFixture() {
  const characters = [
    { name: '洛挽心', affiliation: '南梁古国第一青楼醉仙楼及斩仙盟' },
    { name: '商心慈', affiliation: '散修' },
    { name: 'ACharacterNameWithoutAnySpaces'.repeat(3), affiliation: '南梁古国第一青楼醉仙楼及斩仙盟' },
  ].map(({ name, affiliation }, index): BuiltinGalleryCharacter => {
    const id = index + 1;
    return {
      id, entryId: builtinWikiEntryId(id), name, affiliation, affiliations: [affiliation], aliases: [],
      gender: '女', world: '玄天界', realm: '凡人', realmTier: '凡人',
      cardSummary: 'Character card layout fixture.',
    };
  });

  return <AppRouterContext.Provider value={createFixtureAppRouter('character-cards')}>
    <section className="c-character-virtual-grid l-character-grid" aria-label="Character cards">
      {characters.map((character) => <CharacterCard key={character.entryId}
        character={character} source={{ kind: 'builtin', version: 'v54' }} favorite={false}
        onToggleFavorite={() => undefined} onOpen={() => undefined}
      />)}
    </section>
  </AppRouterContext.Provider>;
}

function CharacterModalFixture() {
  const name = parameters.get('name') ?? '卡斯蒂利亚·哈布斯堡';
  const portraitUrl = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536"/>')}`;
  const character: CharacterRecord = {
    id: 290, name, aliases: ['卡斯蒂利亚_哈布斯堡', '卡斯蒂利亚'],
    enabled: true, sourceComment: '', affiliation: '散修', gender: '女',
    world: '玄天界', realm: '合体初期', realmTier: '合体期', rawText: 'Character profile.',
    images: [{
      url: portraitUrl, width: 1024, height: 1536, theme: 'default', tags: [],
      blurDataURL: '', og: { url: portraitUrl, width: 1024, height: 1536 },
    }],
  };
  const entry: CharacterEntry = { kind: 'builtin', version: 'v54', character };
  return <ModalFrame ariaLabel={name} dialogClassName="c-character-modal c-modal-portrait" onRequestClose={() => undefined}>
    <CharacterDetailContent
      entry={entry}
      body={renderMarkdownBody(characterEntryBodySource(entry))}
      isMobileViewport={matchMedia(MOBILE_MODAL_QUERY).matches}
      mobileActionMenu={<div className="c-character-modal__mobile-action-menu">
        <button type="button" className="c-modal-frame__action" aria-label="More character actions"><Menu aria-hidden="true" /></button>
      </div>}
    />
  </ModalFrame>;
}

function App() {
  const t = useTranslations(chromeMessages);
  const preview = useTranslations(previewMessages);
  const [female, setFemale] = useState(false);
  const [special, setSpecial] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const [order, setOrder] = useState<GalleryOrderMode>('discovery');
  const [light, setLight] = useState(false);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<MarkdownView>('source');
  const [version, setVersion] = useState<VersionKey>(PUBLISHED_VERSION_KEYS.at(-1)!);
  const [detailVersion, setDetailVersion] = useState<VersionKey>(initialDetailVersion);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
  }, [light]);
  const menu = useMemo(() => ({
    label: 'Wiki controls',
    items: [
      { kind: 'custom' as const, key: 'quick-toggles', content: (
        <div className="c-gallery-mobile-menu__quick-toggles" role="group" aria-label="Quick options">
          <PortraitVariantButton id="fixture-female" active={female} onActiveChange={setFemale} disabled={false} />
          <SpecialPortraitButton id="fixture-special" active={special} onActiveChange={setSpecial} disabled={false} />
          <FavoritesOnlyButton id="fixture-favorites" favoritesOnly={favorites} onFavoritesOnlyChange={setFavorites} />
        </div>
      ) },
      { kind: 'custom' as const, key: 'sort', content: <SortModeControl mode={order} rankingState="ready" onModeChange={setOrder} /> },
      { kind: 'custom' as const, key: 'filters', content: <MobileShellFilterMenuActions activeFilterCount={2} onOpenFilters={() => {}} onResetFilters={() => {}} /> },
      { kind: 'custom' as const, key: 'version', content: <VersionMenuGroup label={locale === 'zh' ? '版本' : 'Version'} version={version} onVersionChange={setVersion} /> },
    ],
  }), [female, special, favorites, order, version]);
  const footer = useMemo<readonly MobileShellMenuItem[]>(() => [
    { kind: 'action', key: 'notifications', label: locale === 'zh' ? '通知' : 'Notifications', icon: Bell },
    { kind: 'toggle', key: 'theme', label: locale === 'zh' ? '亮色模式' : 'Light mode', icon: Sun, checked: light, onCheckedChange: setLight },
    { kind: 'action', key: 'settings', label: locale === 'zh' ? '设置' : 'Settings', icon: Settings },
  ], [light]);
  const search = useMemo(() => ({ label: 'Search', value: query, onValueChange: setQuery }), [query]);
  return (
    <MobileShell title="Wiki" hideChrome={topbarPreview} tabs={[]} menuFooterItems={footer} linkComponent={Link}>
      <MobileShellChrome menu={menu} search={search} />
      {topbarPreview ? (
        <header className="c-gallery-topbar">
          <Topbar>
            <button type="button" className="c-topbar__icon" aria-label={t('expandDirectory')}><Menu aria-hidden="true" /></button>
            <a className="c-topbar__brand" href={`/?topbar&locale=${locale}`}>{t('daoyuan')}<em>WIKI</em></a>
            <TopbarMenu label={t('characters')}>
              <nav aria-label={t('wikiNavigation')}>
                <a href="#characters" aria-current="page"><Users aria-hidden="true" />{t('characters')}</a>
                <a href="#lore"><BookOpen aria-hidden="true" />{t('lore')}</a>
                <a href="#fortunes"><Sparkles aria-hidden="true" />{t('fortunes')}</a>
                <a href="#changelog"><History aria-hidden="true" />{t('changelog')}</a>
              </nav>
            </TopbarMenu>
            <div className="c-gallery-topbar__version"><VersionControl version={version} onVersionChange={setVersion} /></div>
            <div className="c-topbar__search" role="search">
              <input type="search" aria-label={t('searchCharacters')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('searchPlaceholder')} />
            </div>
            <div className="c-topbar__actions">
              <button type="button" className="c-topbar__icon" aria-label={preview('notifications')}><Bell aria-hidden="true" /></button>
              <button type="button" className="c-topbar__icon" aria-label={t('rankings')}><Trophy aria-hidden="true" /></button>
              <button type="button" className="c-topbar__icon" aria-label={preview('theme')} onClick={() => setLight((value) => !value)}>{light ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}</button>
              <button type="button" className="c-topbar__icon" aria-label={t('settings')}><Settings aria-hidden="true" /></button>
              <a href="#workshop" className="c-topbar__exit"><Store aria-hidden="true" /><span>{t('workshop')}</span><ArrowUpRight aria-hidden="true" /></a>
            </div>
          </Topbar>
        </header>
      ) : null}
      <main style={{ padding: '5rem 1rem' }}>
        {parameters.has('character-cards') ? <CharacterCardsFixture /> : <>
        <h2>{topbarPreview ? preview('title') : 'Mobile navigation controls'}</h2>
        <p>{topbarPreview ? preview('description') : 'Open the menu to compare the real controls at the shared 40px size.'}</p>
        {topbarPreview ? <p aria-live="polite">{preview('current', { version: VERSION_LABELS[version] })}</p> : <MarkdownViewTabs label="Text view" value={view} onChange={setView} />}
        <section aria-label="Version selectors" style={{ display: 'flex', alignItems: 'center', gap: '2rem', marginBlock: '2rem' }}>
          {topbarPreview ? <span>{preview('details')}</span> : <VersionControl version={version} onVersionChange={setVersion} />}
          <ModalVersionSelect version={detailVersion} onVersionChange={setDetailVersion} availableVersions={detailVersionsWithEntry} />
        </section>
        {topbarPreview ? <a href={`/?locale=${locale}`}>{preview('mobile')}</a> : null}
        </>}
      </main>
    </MobileShell>
  );
}

createRoot(document.getElementById('root')!).render(<LocaleProvider initialLocale={locale}>{parameters.has('character-modal') ? <CharacterModalFixture /> : <App />}</LocaleProvider>);

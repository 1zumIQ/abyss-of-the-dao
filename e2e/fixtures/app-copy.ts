/**
 * Accessible names owned by catalogs this workspace may not import: app
 * catalogs are implementation files under the module boundaries, and the
 * package catalogs below are not public entries of a package E2E depends on.
 * Each group mirrors one catalog, keyed as it is, so a copy edit changes one
 * line here. Prefer `copy()` from `./copy` for catalogs E2E can import.
 */
export function catalog<const Messages extends Readonly<Record<string, string>>>(messages: Messages) {
  return (key: keyof Messages & string, parameters: Readonly<Record<string, string>> = {}) => (
    messages[key]!.replace(/\{(\w+)\}/gu, (match, name: string) => parameters[name] ?? match)
  );
}

/** apps/wiki/src/features/gallery/gallery-client-messages.ts */
export const wikiGallery = catalog({
  daoyuanCharacterCatalog: 'DaoYuan character catalog',
  characterCatalog: 'Character catalog',
  searchCharacters: 'Search characters',
  characterFilters: 'Character filters',
  characterList: 'Character list',
  expandCharacterFilters: 'Expand filters',
  collapseCharacterFilters: 'Collapse filters',
});

/** apps/wiki/src/features/gallery/components/messages.ts */
export const wikiGalleryState = catalog({
  loadingCharacterFilters: 'Loading filters',
  noMatchingCharacters: 'No matching characters',
  collapseFilterGroup: 'Collapse filter group',
});

/** apps/wiki/src/app/composition/chrome-messages.ts */
export const wikiChrome = catalog({
  expandDirectory: 'Expand sidebar',
  collapseDirectory: 'Collapse sidebar',
});

/** apps/wiki/src/features/lore/messages.ts */
export const wikiLore = catalog({
  loreCategories: 'Lore categories',
  loreContent: 'Lore content',
  noMatchingLore: 'No matching lore entries',
  viewCategory: 'View category',
});

/** apps/wiki/src/app/[locale]/[version]/fortunes/_components/messages.ts */
export const wikiFortune = catalog({
  fortuneLibrary: 'Fortune library',
  noMatchingFortunes: 'No matching fortunes',
});

/** apps/wiki/src/app/[locale]/(route-modal)/changelog/_components/messages.ts */
export const wikiChangelog = catalog({
  loreArtworkChanges: 'Lore and artwork changes',
});

/** apps/wiki/src/features/modal/messages.ts */
export const wikiModal = catalog({
  returnToPreviousItem: 'Back',
  detailVersion: 'Detail version',
  openInWiki: 'Open in Daoyuan WIKI',
  share: 'Share',
});

/** packages/applause/src/ui/messages.ts */
export const applausePopularity = catalog({
  viewCharacterPopularity: 'View {p0} popularity, this week: {p1}',
  characterPopularity: '{p0} popularity',
  today: 'Today',
  thisWeek: 'This week',
  thisMonth: 'This month',
  thisYear: 'This year',
  allTime: 'All time',
});

/** apps/wiki/src/app/composition/route-messages.ts, Chinese */
export const wikiRouteZh = catalog({
  galleryDescription: '《道渊》{p0} 版本人物图鉴，收录人物立绘、设定与档案。',
});

/** apps/workshop/src/app/workshop/_lib/application-messages.ts, Chinese */
export const workshopApplicationZh = catalog({
  'metadata.publicDirectoryDescription': '浏览道渊 MOD 和 DLC 的版本、依赖与介绍。',
});

/** packages/workshop-client/src/shell/messages.ts */
export const workshopShell = catalog({
  'workshoptavernsessioncontrols.closeWorkshop': 'Close Workshop',
  'workshoptavernsessioncontrols.statusThenClose': '{value1}, {value2}',
  'workshoptavernconnectionlabel.connected': 'Connected',
});

/** packages/previewer/src/workshop/panel/tavern-snapshot-messages.ts */
export const tavernSnapshot = catalog({
  read_again: 'Read again',
});

/** packages/workshop-client/src/access-gate/messages.ts */
export const workshopAccess = catalog({
  entrySignInTitle: 'Sign in to view entries',
  signIn: 'Sign in with Discord',
});

/** packages/terms-widget/src/messages.ts, keyed by its English text */
export const termWidget = catalog({
  'Workshop · Character': 'Workshop · Character',
  'Explore lore': 'Explore lore',
  Character: 'Character',
});

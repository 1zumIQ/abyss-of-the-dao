export const cases = [
  {
    id: 'wiki-share-error',
    label: 'Share route error',
    group: 'Wiki route errors',
    source: 'apps/wiki/src/app/[locale]/(route-modal)/share/error.tsx',
    description: 'The share route error boundary with its retry action.',
  },
  {
    id: 'wiki-embed-error',
    label: 'Embedded page error',
    group: 'Wiki route errors',
    source: 'apps/wiki/src/app/[locale]/embed/error.tsx',
    description: 'The embedded page error boundary; click the surface to close.',
  },
  {
    id: 'wiki-page-not-found',
    label: 'Page not found',
    group: 'Wiki not found',
    source: 'apps/wiki/src/app/[locale]/not-found.tsx',
  },
  {
    id: 'wiki-version-not-found',
    label: 'Version not found',
    group: 'Wiki not found',
    source: 'apps/wiki/src/app/[locale]/[version]/not-found.tsx',
  },
  {
    id: 'wiki-character-not-found',
    label: 'Character not found',
    group: 'Wiki not found',
    source: 'apps/wiki/src/app/[locale]/[version]/characters/[name]/not-found.tsx',
  },
  {
    id: 'wiki-share-not-found',
    label: 'Share link not found',
    group: 'Wiki not found',
    source: 'apps/wiki/src/app/[locale]/(route-modal)/share/not-found.tsx',
  },
  {
    id: 'wiki-embed-not-found',
    label: 'Embedded page not found',
    group: 'Wiki not found',
    source: 'apps/wiki/src/app/[locale]/embed/not-found.tsx',
  },
  {
    id: 'wiki-character-search-retry',
    label: 'Character search failure with retry',
    group: 'Wiki data failures',
    source: 'apps/wiki/src/modules/catalog/gallery/ui/StateViews.tsx',
    description: 'The existing gallery results state for a recoverable search failure.',
  },
  {
    id: 'wiki-character-search-refresh',
    label: 'Character search failure requiring refresh',
    group: 'Wiki data failures',
    source: 'apps/wiki/src/modules/catalog/gallery/ui/StateViews.tsx',
    description: 'The existing gallery results state for an incompatible search index.',
  },
  {
    id: 'wiki-lore-search-retry',
    label: 'Lore search failure with retry',
    group: 'Wiki data failures',
    source: 'apps/wiki/src/app/composition/lore/LoreDirectoryPages.tsx',
    description: 'The existing lore search results page for a recoverable failure.',
  },
  {
    id: 'wiki-lore-search-refresh',
    label: 'Lore search failure requiring refresh',
    group: 'Wiki data failures',
    source: 'apps/wiki/src/app/composition/lore/LoreDirectoryPages.tsx',
    description: 'The existing lore search results page for an incompatible search index.',
  },
  {
    id: 'wiki-character-modal-error',
    label: 'Character details failure in a modal',
    group: 'Wiki data failures',
    source: 'apps/wiki/src/modules/catalog/modal/character/ModalCharacterRouteView.tsx',
    description: 'The real character route view with failed assets held in an isolated SWR cache.',
  },
] as const;

export type WikiErrorCaseId = typeof cases[number]['id'];

export type ModuleRuntimeKind =
  | 'browser-safe'
  | 'client'
  | 'server'
  | 'widget'
  | 'build'
  | 'generated';

export type PublicEntryDefinition = {
  id: string;
  sourceRoot: string;
  entryFile: string;
  importPath: string;
  additionalEntries?: readonly Readonly<{
    entryFile: string;
    importPath: string;
  }>[];
  runtimeKind: ModuleRuntimeKind;
};

export type PrivateAreaDefinition = {
  id: string;
  sourceRoot: string;
  runtimeKind: ModuleRuntimeKind;
};

export type AllowedEntryEdge = {
  from: string;
  to: string;
};

export type TestSupportEntryDefinition = {
  id: string;
  entryFile: string;
  importPath: string;
};

export type ModuleBoundaryConfig = {
  srcTopLevelRoots: readonly string[];
  strictSourceRoots: readonly string[];
  retiredSourceRoots: readonly string[];
  /**
   * Roots whose immediate child directories are independently owned business
   * modules. Runtime imports between those children must be acyclic.
   */
  acyclicModuleRoots?: readonly string[];
  publicEntries: readonly PublicEntryDefinition[];
  privateAreas: readonly PrivateAreaDefinition[];
  testSupportEntries: readonly TestSupportEntryDefinition[];
  allowedEntryEdges: readonly AllowedEntryEdge[];
};

const legacyModuleBoundaryConfig: ModuleBoundaryConfig = {
  srcTopLevelRoots: [
    'src/app',
    'src/modules',
    'src/platform',
    'src/shared',
    'src/generated',
  ],
  strictSourceRoots: [
    'src/modules',
    'src/platform',
    'src/shared',
    'src/generated',
  ],
  retiredSourceRoots: [
    'src/applause',
    'src/assets',
    'src/auth',
    'src/components',
    'src/config',
    'src/domain',
    'src/hooks',
    'src/lib',
    'src/navigation',
    'src/server',
    'src/test',
    'src/widget',
  ],
  publicEntries: [
    {
      id: 'shared.lib',
      sourceRoot: 'src/shared/lib',
      entryFile: 'src/shared/lib/index.ts',
      importPath: '@/shared/lib',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'shared.ui',
      sourceRoot: 'src/shared/ui',
      entryFile: 'src/shared/ui/index.ts',
      importPath: '@/shared/ui',
      additionalEntries: [
        {
          entryFile: 'src/shared/ui/ActionDrawer.tsx',
          importPath: '@/shared/ui/ActionDrawer',
        },
        {
          entryFile: 'src/shared/ui/CatalogResultsState.tsx',
          importPath: '@/shared/ui/CatalogResultsState',
        },
        {
          entryFile: 'src/shared/ui/CatalogSearchControls.tsx',
          importPath: '@/shared/ui/CatalogSearchControls',
        },
        {
          entryFile: 'src/shared/ui/IntentLink.tsx',
          importPath: '@/shared/ui/IntentLink',
        },
        {
          entryFile: 'src/shared/ui/IntentPrefetchLink.tsx',
          importPath: '@/shared/ui/IntentPrefetchLink',
        },
        {
          entryFile: 'src/shared/ui/LoadingSkeleton.tsx',
          importPath: '@/shared/ui/LoadingSkeleton',
        },
        {
          entryFile: 'src/shared/ui/SearchHighlight.tsx',
          importPath: '@/shared/ui/SearchHighlight',
        },
        {
          entryFile: 'src/shared/ui/ToastProvider.tsx',
          importPath: '@/shared/ui/ToastProvider',
        },
        {
          entryFile: 'src/shared/ui/WikiMainNavigationLink.tsx',
          importPath: '@/shared/ui/WikiMainNavigationLink',
        },
        {
          entryFile: 'src/shared/ui/useHydrated.ts',
          importPath: '@/shared/ui/useHydrated',
        },
        {
          entryFile: 'src/shared/ui/useWikiWindowVirtualizer.ts',
          importPath: '@/shared/ui/useWikiWindowVirtualizer',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'platform.http',
      sourceRoot: 'src/platform/http',
      entryFile: 'src/platform/http/index.ts',
      importPath: '@/platform/http',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'platform.http.server',
      sourceRoot: 'src/platform/http/server',
      entryFile: 'src/platform/http/server/index.ts',
      importPath: '@/platform/http/server',
      runtimeKind: 'server',
    },
    {
      id: 'platform.redis',
      sourceRoot: 'src/platform/redis',
      entryFile: 'src/platform/redis/index.ts',
      importPath: '@/platform/redis',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'platform.redis.server',
      sourceRoot: 'src/platform/redis/server',
      entryFile: 'src/platform/redis/server/index.ts',
      importPath: '@/platform/redis/server',
      runtimeKind: 'server',
    },
    {
      id: 'platform.embedded',
      sourceRoot: 'src/platform/embedded',
      entryFile: 'src/platform/embedded/index.ts',
      importPath: '@/platform/embedded',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'auth.config',
      sourceRoot: 'src/modules/auth/config',
      entryFile: 'src/modules/auth/config/index.ts',
      importPath: '@/modules/auth/config',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'auth.client',
      sourceRoot: 'src/modules/auth/client',
      entryFile: 'src/modules/auth/client/index.ts',
      importPath: '@/modules/auth/client',
      additionalEntries: [
        {
          entryFile: 'src/modules/auth/client/AuthProvider.tsx',
          importPath: '@/modules/auth/client/AuthProvider',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'auth.ui',
      sourceRoot: 'src/modules/auth/ui',
      entryFile: 'src/modules/auth/ui/index.ts',
      importPath: '@/modules/auth/ui',
      additionalEntries: [
        {
          entryFile: 'src/modules/auth/ui/DiscordAuthDialogs.tsx',
          importPath: '@/modules/auth/ui/DiscordAuthDialogs',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'auth.session.server',
      sourceRoot: 'src/modules/auth/session/server',
      entryFile: 'src/modules/auth/session/server/index.ts',
      importPath: '@/modules/auth/session/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.discord-oauth.server',
      sourceRoot: 'src/modules/auth/discord-oauth/server',
      entryFile: 'src/modules/auth/discord-oauth/server/index.ts',
      importPath: '@/modules/auth/discord-oauth/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.embed-session.server',
      sourceRoot: 'src/modules/auth/embed-session/server',
      entryFile: 'src/modules/auth/embed-session/server/index.ts',
      importPath: '@/modules/auth/embed-session/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.external-embed.server',
      sourceRoot: 'src/modules/auth/external-embed/server',
      entryFile: 'src/modules/auth/external-embed/server/index.ts',
      importPath: '@/modules/auth/external-embed/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.dpop-consumer.server',
      sourceRoot: 'src/modules/auth/dpop-consumer/server',
      entryFile: 'src/modules/auth/dpop-consumer/server/index.ts',
      importPath: '@/modules/auth/dpop-consumer/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.server',
      sourceRoot: 'src/modules/auth/server',
      entryFile: 'src/modules/auth/server/index.ts',
      importPath: '@/modules/auth/server',
      runtimeKind: 'server',
    },
    {
      id: 'auth.server.principal',
      sourceRoot: 'src/modules/auth/server/principal',
      entryFile: 'src/modules/auth/server/principal/index.ts',
      importPath: '@/modules/auth/server/principal',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.versioning',
      sourceRoot: 'src/modules/catalog/versioning',
      entryFile: 'src/modules/catalog/versioning/index.ts',
      importPath: '@daoyuan/catalog/versioning',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/versioning/registry.ts',
          importPath: '@daoyuan/catalog/versioning/registry',
        },
        {
          entryFile: 'src/modules/catalog/versioning/policy.ts',
          importPath: '@daoyuan/catalog/versioning/policy',
        },
        {
          entryFile: 'src/modules/catalog/versioning/normalization.ts',
          importPath: '@daoyuan/catalog/versioning/normalization',
        },
        {
          entryFile: 'src/modules/catalog/versioning/core-version.ts',
          importPath: '@daoyuan/catalog/versioning/core-version',
        },
      ],
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.data.server',
      sourceRoot: 'src/modules/catalog/data/server',
      entryFile: 'src/modules/catalog/data/server/index.ts',
      importPath: '@daoyuan/catalog-data/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.character.domain',
      sourceRoot: 'src/modules/catalog/character/domain',
      entryFile: 'src/modules/catalog/character/domain/index.ts',
      importPath: '@daoyuan/catalog/character/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.character.routes',
      sourceRoot: 'src/modules/catalog/character/routes',
      entryFile: 'src/modules/catalog/character/routes/index.ts',
      importPath: '@daoyuan/catalog/character/routes',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.character.query',
      sourceRoot: 'src/modules/catalog/character/query',
      entryFile: 'src/modules/catalog/character/query/index.ts',
      importPath: '@/modules/catalog/character/query',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.character.ui',
      sourceRoot: 'src/modules/catalog/character/ui',
      entryFile: 'src/modules/catalog/character/ui/index.ts',
      importPath: '@/modules/catalog/character/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.character.contracts',
      sourceRoot: 'src/modules/catalog/character/contracts',
      entryFile: 'src/modules/catalog/character/contracts/index.ts',
      importPath: '@/modules/catalog/character/contracts',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.lore.domain',
      sourceRoot: 'src/modules/catalog/lore/domain',
      entryFile: 'src/modules/catalog/lore/domain/index.ts',
      importPath: '@daoyuan/catalog/lore/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.lore.routes',
      sourceRoot: 'src/modules/catalog/lore/routes',
      entryFile: 'src/modules/catalog/lore/routes/index.ts',
      importPath: '@daoyuan/catalog/lore/routes',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.lore.query',
      sourceRoot: 'src/modules/catalog/lore/query',
      entryFile: 'src/modules/catalog/lore/query/index.ts',
      importPath: '@/modules/catalog/lore/query',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.lore.ui',
      sourceRoot: 'src/modules/catalog/lore/ui',
      entryFile: 'src/modules/catalog/lore/ui/LoreSearchNavigation.tsx',
      importPath: '@/modules/catalog/lore/ui/LoreSearchNavigation',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.fortune.domain',
      sourceRoot: 'src/modules/catalog/fortune/domain',
      entryFile: 'src/modules/catalog/fortune/domain/index.ts',
      importPath: '@daoyuan/catalog/fortune/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.fortune.routes',
      sourceRoot: 'src/modules/catalog/fortune/routes',
      entryFile: 'src/modules/catalog/fortune/routes/index.ts',
      importPath: '@/modules/catalog/fortune/routes',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.fortune.query',
      sourceRoot: 'src/modules/catalog/fortune/query',
      entryFile: 'src/modules/catalog/fortune/query/index.ts',
      importPath: '@/modules/catalog/fortune/query',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.fortune.ui',
      sourceRoot: 'src/modules/catalog/fortune/ui',
      entryFile: 'src/modules/catalog/fortune/ui/index.ts',
      importPath: '@/modules/catalog/fortune/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.search',
      sourceRoot: 'src/modules/catalog/search',
      entryFile: 'src/modules/catalog/search/index.ts',
      importPath: '@daoyuan/catalog/search',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/search/search-contract.ts',
          importPath: '@daoyuan/catalog/search/contracts',
        },
        {
          entryFile: 'src/modules/catalog/search/substring-search.ts',
          importPath: '@daoyuan/catalog/search/substring',
        },
      ],
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.domain',
      sourceRoot: 'src/modules/catalog/terms/domain',
      entryFile: 'src/modules/catalog/terms/domain/index.ts',
      importPath: '@daoyuan/catalog/terms/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.index',
      sourceRoot: 'src/modules/catalog/terms/index',
      entryFile: 'src/modules/catalog/terms/index/index.ts',
      importPath: '@daoyuan/catalog/terms/index',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.popover',
      sourceRoot: 'src/modules/catalog/terms/popover',
      entryFile: 'src/modules/catalog/terms/popover/index.ts',
      importPath: '@daoyuan/catalog/terms/popover',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.widget',
      sourceRoot: 'src/modules/catalog/terms/widget',
      entryFile: 'src/modules/catalog/terms/widget/index.ts',
      importPath: '@/modules/catalog/terms/widget',
      runtimeKind: 'widget',
    },
    {
      id: 'catalog.applause.domain',
      sourceRoot: 'src/modules/catalog/applause/domain',
      entryFile: 'src/modules/catalog/applause/domain/index.ts',
      importPath: '@daoyuan/catalog/applause/domain',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/applause/domain/contracts.ts',
          importPath: '@daoyuan/catalog/applause/domain/contracts',
        },
        {
          entryFile: 'src/modules/catalog/applause/domain/periods.ts',
          importPath: '@daoyuan/catalog/applause/domain/periods',
        },
        {
          entryFile: 'src/modules/catalog/applause/domain/ranking.ts',
          importPath: '@daoyuan/catalog/applause/domain/ranking',
        },
        {
          entryFile: 'src/modules/catalog/applause/domain/registry.ts',
          importPath: '@daoyuan/catalog/applause/domain/registry',
        },
      ],
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.applause.application',
      sourceRoot: 'src/modules/catalog/applause/application',
      entryFile: 'src/modules/catalog/applause/application/index.ts',
      importPath: '@/modules/catalog/applause/application',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.applause.protocol',
      sourceRoot: 'src/modules/catalog/applause/protocol',
      entryFile: 'src/modules/catalog/applause/protocol/index.ts',
      importPath: '@daoyuan/catalog/applause/protocol',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.applause.client',
      sourceRoot: 'src/modules/catalog/applause/client',
      entryFile: 'src/modules/catalog/applause/client/ApplauseProvider.tsx',
      importPath: '@/modules/catalog/applause/client/ApplauseProvider',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/applause/client/ApplauseCoreBoundary.tsx',
          importPath: '@/modules/catalog/applause/client/ApplauseCoreBoundary',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/auth-events.ts',
          importPath: '@/modules/catalog/applause/client/auth-events',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/client-store-contract.ts',
          importPath: '@/modules/catalog/applause/client/client-store-contract',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/client-store.ts',
          importPath: '@/modules/catalog/applause/client/client-store',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/inert-client-store.ts',
          importPath: '@/modules/catalog/applause/client/inert-client-store',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/ui-dependencies.tsx',
          importPath: '@/modules/catalog/applause/client/ui-dependencies',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/display.ts',
          importPath: '@/modules/catalog/applause/client/display',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/feedback-events.ts',
          importPath: '@/modules/catalog/applause/client/feedback-events',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/feedback-presentation.ts',
          importPath: '@/modules/catalog/applause/client/feedback-presentation',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/long-press-events.ts',
          importPath: '@/modules/catalog/applause/client/long-press-events',
        },
        {
          entryFile: 'src/modules/catalog/applause/client/quota.ts',
          importPath: '@/modules/catalog/applause/client/quota',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.applause.ui',
      sourceRoot: 'src/modules/catalog/applause/ui',
      entryFile: 'src/modules/catalog/applause/ui/index.ts',
      importPath: '@/modules/catalog/applause/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.applause.embed',
      sourceRoot: 'src/modules/catalog/applause/embed',
      entryFile: 'src/modules/catalog/applause/embed/index.ts',
      importPath: '@/modules/catalog/applause/embed',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.applause.server',
      sourceRoot: 'src/modules/catalog/applause/server',
      entryFile: 'src/modules/catalog/applause/server/index.ts',
      importPath: '@/modules/catalog/applause/server',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/applause/server/ranking-cache.ts',
          importPath: '@/modules/catalog/applause/server/ranking-cache',
        },
      ],
      runtimeKind: 'server',
    },
    {
      id: 'catalog.applause.build',
      sourceRoot: 'src/modules/catalog/applause/build',
      entryFile: 'src/modules/catalog/applause/build/index.ts',
      importPath: '@/modules/catalog/applause/build',
      runtimeKind: 'build',
    },
    {
      id: 'catalog.applause.widget',
      sourceRoot: 'src/modules/catalog/applause/widget',
      entryFile: 'src/modules/catalog/applause/widget/index.ts',
      importPath: '@/modules/catalog/applause/widget',
      runtimeKind: 'widget',
    },
    {
      id: 'catalog.sharing.domain',
      sourceRoot: 'src/modules/catalog/sharing/domain',
      entryFile: 'src/modules/catalog/sharing/domain/index.ts',
      importPath: '@/modules/catalog/sharing/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.sharing.client',
      sourceRoot: 'src/modules/catalog/sharing/client',
      entryFile: 'src/modules/catalog/sharing/client/index.ts',
      importPath: '@/modules/catalog/sharing/client',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/sharing/client/sharing-client-context.tsx',
          importPath: '@/modules/catalog/sharing/client/sharing-client-context',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.sharing.ui',
      sourceRoot: 'src/modules/catalog/sharing/ui',
      entryFile: 'src/modules/catalog/sharing/ui/index.ts',
      importPath: '@/modules/catalog/sharing/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.sharing.server',
      sourceRoot: 'src/modules/catalog/sharing/server',
      entryFile: 'src/modules/catalog/sharing/server/index.ts',
      importPath: '@/modules/catalog/sharing/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.sharing.modal-opening',
      sourceRoot: 'src/modules/catalog/sharing/modal-opening',
      entryFile: 'src/modules/catalog/sharing/modal-opening/index.ts',
      importPath: '@/modules/catalog/sharing/modal-opening',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.preferences.domain',
      sourceRoot: 'src/modules/catalog/preferences/domain',
      entryFile: 'src/modules/catalog/preferences/domain/index.ts',
      importPath: '@/modules/catalog/preferences/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.preferences.migration',
      sourceRoot: 'src/modules/catalog/preferences/migration',
      entryFile: 'src/modules/catalog/preferences/migration/index.ts',
      importPath: '@/modules/catalog/preferences/migration',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.preferences.client',
      sourceRoot: 'src/modules/catalog/preferences/client',
      entryFile: 'src/modules/catalog/preferences/client/index.ts',
      importPath: '@/modules/catalog/preferences/client',
      additionalEntries: [
        {
          entryFile:
            'src/modules/catalog/preferences/client/UserPreferencesProvider.tsx',
          importPath:
            '@/modules/catalog/preferences/client/UserPreferencesProvider',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.preferences.ui',
      sourceRoot: 'src/modules/catalog/preferences/ui',
      entryFile: 'src/modules/catalog/preferences/ui/RuntimeChrome.tsx',
      importPath: '@/modules/catalog/preferences/ui/RuntimeChrome',
      additionalEntries: [
        {
          entryFile:
            'src/modules/catalog/preferences/ui/CharacterActionButton.tsx',
          importPath:
            '@/modules/catalog/preferences/ui/CharacterActionButton',
        },
        {
          entryFile:
            'src/modules/catalog/preferences/ui/DomainMigrationImport.tsx',
          importPath:
            '@/modules/catalog/preferences/ui/DomainMigrationImport',
        },
        {
          entryFile: 'src/modules/catalog/preferences/ui/FavoriteButton.tsx',
          importPath: '@/modules/catalog/preferences/ui/FavoriteButton',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.gallery.server',
      sourceRoot: 'src/modules/catalog/gallery/server',
      entryFile: 'src/modules/catalog/gallery/server/index.ts',
      importPath: '@/modules/catalog/gallery/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.gallery.contracts',
      sourceRoot: 'src/modules/catalog/gallery/contracts',
      entryFile: 'src/modules/catalog/gallery/contracts/index.ts',
      importPath: '@/modules/catalog/gallery/contracts',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.gallery.client',
      sourceRoot: 'src/modules/catalog/gallery/client',
      entryFile: 'src/modules/catalog/gallery/client/index.ts',
      importPath: '@/modules/catalog/gallery/client',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/gallery/client/GalleryClient.tsx',
          importPath: '@/modules/catalog/gallery/client/GalleryClient',
        },
        {
          entryFile:
            'src/modules/catalog/gallery/client/gallery-client-context.tsx',
          importPath:
            '@/modules/catalog/gallery/client/gallery-client-context',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.gallery.ui',
      sourceRoot: 'src/modules/catalog/gallery/ui',
      entryFile: 'src/modules/catalog/gallery/ui/index.ts',
      importPath: '@/modules/catalog/gallery/ui',
      additionalEntries: [
        {
          entryFile:
            'src/modules/catalog/gallery/ui/GalleryLoadingState.tsx',
          importPath:
            '@/modules/catalog/gallery/ui/GalleryLoadingState',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.gallery.modal-opening',
      sourceRoot: 'src/modules/catalog/gallery/modal-opening',
      entryFile: 'src/modules/catalog/gallery/modal-opening/index.ts',
      importPath: '@/modules/catalog/gallery/modal-opening',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.character-detail.server',
      sourceRoot: 'src/modules/catalog/character-detail/server',
      entryFile: 'src/modules/catalog/character-detail/server/index.ts',
      importPath: '@/modules/catalog/character-detail/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.character-detail.ui',
      sourceRoot: 'src/modules/catalog/character-detail/ui',
      entryFile: 'src/modules/catalog/character-detail/ui/index.ts',
      importPath: '@/modules/catalog/character-detail/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.modal.contracts',
      sourceRoot: 'src/modules/catalog/modal/contracts',
      entryFile: 'src/modules/catalog/modal/contracts/index.ts',
      importPath: '@/modules/catalog/modal/contracts',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.modal.routes',
      sourceRoot: 'src/modules/catalog/modal/routes',
      entryFile: 'src/modules/catalog/modal/routes/index.ts',
      importPath: '@/modules/catalog/modal/routes',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.modal.client',
      sourceRoot: 'src/modules/catalog/modal/client',
      entryFile: 'src/modules/catalog/modal/client/index.ts',
      importPath: '@/modules/catalog/modal/client',
      additionalEntries: [
        {
          entryFile:
            'src/modules/catalog/modal/client/ModalInteractionProvider.tsx',
          importPath:
            '@/modules/catalog/modal/client/ModalInteractionProvider',
        },
        {
          entryFile:
            'src/modules/catalog/modal/client/RouteModalCoordinator.tsx',
          importPath:
            '@/modules/catalog/modal/client/RouteModalCoordinator',
        },
        {
          entryFile: 'src/modules/catalog/modal/client/ModalBackdrop.tsx',
          importPath: '@/modules/catalog/modal/client/ModalBackdrop',
        },
        {
          entryFile: 'src/modules/catalog/modal/client/modal-media.ts',
          importPath: '@/modules/catalog/modal/client/modal-media',
        },
        {
          entryFile:
            'src/modules/catalog/modal/client/modal-page-scroll-lock.ts',
          importPath:
            '@/modules/catalog/modal/client/modal-page-scroll-lock',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.modal.loading',
      sourceRoot: 'src/modules/catalog/modal/loading',
      entryFile: 'src/modules/catalog/modal/loading/index.ts',
      importPath: '@/modules/catalog/modal/loading',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.modal.embed.protocol',
      sourceRoot: 'src/modules/catalog/modal/embed/protocol',
      entryFile: 'src/modules/catalog/modal/embed/protocol/index.ts',
      importPath: '@daoyuan/catalog/embed/protocol/messages',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.modal.embed.routes',
      sourceRoot: 'src/modules/catalog/modal/embed/routes',
      entryFile: 'src/modules/catalog/modal/embed/routes/index.ts',
      importPath: '@/modules/catalog/modal/embed/routes',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.modal.embed.client',
      sourceRoot: 'src/modules/catalog/modal/embed/client',
      entryFile: 'src/modules/catalog/modal/embed/client/index.ts',
      importPath: '@/modules/catalog/modal/embed/client',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.modal.server',
      sourceRoot: 'src/modules/catalog/modal/server',
      entryFile: 'src/modules/catalog/modal/server/index.ts',
      importPath: '@/modules/catalog/modal/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.modal.ui',
      sourceRoot: 'src/modules/catalog/modal',
      entryFile: 'src/modules/catalog/modal/ui/RouteModalCoordinatorProvider.tsx',
      importPath: '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/modal/character/CharacterModalShell.tsx',
          importPath: '@/modules/catalog/modal/character/CharacterModalShell',
        },
        {
          entryFile: 'src/modules/catalog/modal/character/ModalCharacterRouteView.tsx',
          importPath: '@/modules/catalog/modal/character/ModalCharacterRouteView',
        },
        {
          entryFile: 'src/modules/catalog/modal/lore/LoreModalShell.tsx',
          importPath: '@/modules/catalog/modal/lore/LoreModalShell',
        },
        {
          entryFile: 'src/modules/catalog/modal/lore/ModalLoreRouteView.tsx',
          importPath: '@/modules/catalog/modal/lore/ModalLoreRouteView',
        },
        {
          entryFile: 'src/modules/catalog/modal/ui/EmbedWikiLink.tsx',
          importPath: '@/modules/catalog/modal/ui/EmbedWikiLink',
        },
      ],
      runtimeKind: 'client',
    },
    {
      id: 'catalog.changelog.server',
      sourceRoot: 'src/modules/catalog/changelog/server',
      entryFile: 'src/modules/catalog/changelog/server/index.ts',
      importPath: '@/modules/catalog/changelog/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.changelog.client',
      sourceRoot: 'src/modules/catalog/changelog/client',
      entryFile: 'src/modules/catalog/changelog/client/index.ts',
      importPath: '@/modules/catalog/changelog/client',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.changelog.ui',
      sourceRoot: 'src/modules/catalog/changelog/ui',
      entryFile: 'src/modules/catalog/changelog/ui/index.ts',
      importPath: '@/modules/catalog/changelog/ui',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.changelog.modal-opening',
      sourceRoot: 'src/modules/catalog/changelog/modal-opening',
      entryFile: 'src/modules/catalog/changelog/modal-opening/index.ts',
      importPath: '@/modules/catalog/changelog/modal-opening',
      runtimeKind: 'client',
    },
    {
      id: 'catalog.publishing.server',
      sourceRoot: 'src/modules/catalog/publishing/server',
      entryFile: 'src/modules/catalog/publishing/server/site-url.ts',
      importPath: '@/modules/catalog/publishing/server/site-url',
      additionalEntries: [
        {
          entryFile: 'src/modules/catalog/publishing/server/agent-markdown.ts',
          importPath: '@/modules/catalog/publishing/server/agent-markdown',
        },
        {
          entryFile: 'src/modules/catalog/publishing/server/agent-markdown-routes.ts',
          importPath: '@/modules/catalog/publishing/server/agent-markdown-routes',
        },
        {
          entryFile: 'src/modules/catalog/publishing/server/agent-markdown-paths.ts',
          importPath: '@/modules/catalog/publishing/server/agent-markdown-paths',
        },
        {
          entryFile: 'src/modules/catalog/publishing/server/og-assets.ts',
          importPath: '@/modules/catalog/publishing/server/og-assets',
        },
        {
          entryFile: 'src/modules/catalog/publishing/server/og-render.tsx',
          importPath: '@/modules/catalog/publishing/server/og-render',
        },
      ],
      runtimeKind: 'server',
    },
    {
      id: 'catalog.publishing.metadata',
      sourceRoot: 'src/modules/catalog/publishing/metadata.ts',
      entryFile: 'src/modules/catalog/publishing/metadata.ts',
      importPath: '@/modules/catalog/publishing/metadata',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.publishing.config',
      sourceRoot: 'src/modules/catalog/publishing/config',
      entryFile: 'src/modules/catalog/publishing/config/agent-friendly.mjs',
      importPath: '#publishing/agent-friendly',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.popover.markdown',
      sourceRoot: 'src/modules/catalog/terms/popover/markdown',
      entryFile: 'src/modules/catalog/terms/popover/markdown/index.ts',
      importPath: '@daoyuan/catalog/terms/popover/markdown',
      runtimeKind: 'client',
    },
  ],
  privateAreas: [
    {
      id: 'shared.testing',
      sourceRoot: 'src/shared/testing',
      runtimeKind: 'build',
    },
    {
      id: 'shared.styles',
      sourceRoot: 'src/shared/styles',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.changelog.internal',
      sourceRoot: 'src/modules/catalog/changelog/internal',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.publishing.assets',
      sourceRoot: 'src/modules/catalog/publishing/server/assets',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'generated.catalog',
      sourceRoot: 'src/generated/catalog',
      runtimeKind: 'generated',
    },
    {
      id: 'data.catalog.applause',
      sourceRoot: 'data/catalog/applause',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.applause.server.redis.scripts',
      sourceRoot: 'src/modules/catalog/applause/server/redis/scripts',
      runtimeKind: 'browser-safe',
    },
  ],
  testSupportEntries: [],
  allowedEntryEdges: [
    { from: 'shared.ui', to: 'shared.lib' },

    { from: 'catalog.preferences.domain', to: 'catalog.versioning' },
    { from: 'catalog.preferences.domain', to: 'catalog.character.domain' },
    { from: 'catalog.preferences.migration', to: 'catalog.versioning' },
    { from: 'catalog.preferences.migration', to: 'catalog.preferences.domain' },
    { from: 'catalog.preferences.migration', to: 'platform.http' },
    { from: 'catalog.preferences.client', to: 'catalog.versioning' },
    { from: 'catalog.preferences.client', to: 'catalog.character.domain' },
    { from: 'catalog.preferences.client', to: 'catalog.preferences.domain' },
    { from: 'catalog.preferences.client', to: 'catalog.preferences.migration' },
    { from: 'catalog.preferences.ui', to: 'catalog.preferences.client' },
    { from: 'catalog.preferences.ui', to: 'catalog.preferences.migration' },
    { from: 'catalog.preferences.ui', to: 'shared.lib' },
    { from: 'catalog.preferences.ui', to: 'shared.ui' },

    { from: 'catalog.character.ui', to: 'shared.ui' },

    { from: 'catalog.gallery.server', to: 'catalog.versioning' },
    { from: 'catalog.gallery.server', to: 'catalog.character.query' },
    { from: 'catalog.gallery.server', to: 'catalog.character.domain' },
    { from: 'catalog.gallery.server', to: 'catalog.character.contracts' },
    { from: 'catalog.gallery.server', to: 'catalog.gallery.contracts' },
    { from: 'catalog.gallery.server', to: 'catalog.search' },
    { from: 'catalog.gallery.contracts', to: 'catalog.character.domain' },
    { from: 'catalog.gallery.contracts', to: 'catalog.character.contracts' },
    { from: 'catalog.gallery.contracts', to: 'catalog.preferences.domain' },
    { from: 'catalog.gallery.client', to: 'catalog.versioning' },
    { from: 'catalog.gallery.client', to: 'catalog.character.domain' },
    { from: 'catalog.gallery.client', to: 'catalog.search' },
    { from: 'catalog.gallery.client', to: 'catalog.applause.domain' },
    { from: 'catalog.gallery.client', to: 'catalog.applause.client' },
    { from: 'catalog.gallery.client', to: 'catalog.preferences.client' },
    { from: 'catalog.gallery.client', to: 'catalog.modal.client' },
    { from: 'catalog.gallery.client', to: 'catalog.modal.routes' },
    { from: 'catalog.gallery.client', to: 'catalog.gallery.contracts' },
    { from: 'catalog.gallery.client', to: 'catalog.gallery.ui' },
    { from: 'catalog.gallery.client', to: 'catalog.gallery.modal-opening' },
    { from: 'catalog.gallery.client', to: 'shared.ui' },
    { from: 'catalog.gallery.client', to: 'search.query' },
    { from: 'catalog.gallery.ui', to: 'catalog.versioning' },
    { from: 'catalog.gallery.ui', to: 'catalog.character.domain' },
    { from: 'catalog.gallery.ui', to: 'catalog.character.routes' },
    { from: 'catalog.gallery.ui', to: 'catalog.character.ui' },
    { from: 'catalog.gallery.ui', to: 'catalog.applause.ui' },
    { from: 'catalog.gallery.ui', to: 'catalog.preferences.ui' },
    { from: 'catalog.gallery.ui', to: 'catalog.preferences.domain' },
    { from: 'catalog.gallery.ui', to: 'catalog.gallery.contracts' },
    { from: 'catalog.gallery.ui', to: 'shared.ui' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.versioning' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.character.domain' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.character.routes' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.modal.contracts' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.modal.client' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.modal.routes' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.gallery.contracts' },
    { from: 'catalog.gallery.modal-opening', to: 'catalog.preferences.domain' },

    { from: 'catalog.character-detail.server', to: 'catalog.versioning' },
    { from: 'catalog.character-detail.server', to: 'catalog.character.domain' },
    { from: 'catalog.character-detail.server', to: 'catalog.character.query' },
    { from: 'catalog.character-detail.server', to: 'catalog.lore.domain' },
    { from: 'catalog.character-detail.server', to: 'catalog.lore.query' },
    { from: 'catalog.character-detail.ui', to: 'catalog.versioning' },
    { from: 'catalog.character-detail.ui', to: 'catalog.character.domain' },
    { from: 'catalog.character-detail.ui', to: 'catalog.character.routes' },
    { from: 'catalog.character-detail.ui', to: 'catalog.character.ui' },
    { from: 'catalog.character-detail.ui', to: 'catalog.terms.domain' },
    { from: 'catalog.character-detail.ui', to: 'catalog.terms.popover.markdown' },
    { from: 'catalog.character-detail.ui', to: 'catalog.applause.client' },
    { from: 'catalog.character-detail.ui', to: 'catalog.applause.ui' },
    { from: 'catalog.character-detail.ui', to: 'catalog.sharing.ui' },
    { from: 'catalog.character-detail.ui', to: 'catalog.preferences.client' },
    { from: 'catalog.character-detail.ui', to: 'catalog.preferences.domain' },
    { from: 'catalog.character-detail.ui', to: 'shared.ui' },

    { from: 'catalog.modal.contracts', to: 'catalog.versioning' },
    { from: 'catalog.modal.contracts', to: 'catalog.character.domain' },
    { from: 'catalog.modal.contracts', to: 'catalog.lore.domain' },
    { from: 'catalog.modal.routes', to: 'catalog.character.routes' },
    { from: 'catalog.modal.routes', to: 'catalog.character.domain' },
    { from: 'catalog.modal.routes', to: 'catalog.lore.routes' },
    { from: 'catalog.modal.routes', to: 'catalog.modal.contracts' },
    { from: 'catalog.modal.client', to: 'catalog.versioning' },
    { from: 'catalog.modal.client', to: 'catalog.character.contracts' },
    { from: 'catalog.modal.client', to: 'catalog.sharing.ui' },
    { from: 'catalog.modal.client', to: 'catalog.modal.contracts' },
    { from: 'catalog.modal.client', to: 'catalog.modal.routes' },
    { from: 'catalog.modal.client', to: 'catalog.terms.popover' },
    { from: 'catalog.modal.loading', to: 'catalog.modal.client' },
    { from: 'catalog.modal.loading', to: 'catalog.modal.contracts' },
    { from: 'catalog.modal.loading', to: 'catalog.character.contracts' },
    { from: 'catalog.modal.loading', to: 'catalog.character.ui' },
    { from: 'catalog.modal.loading', to: 'shared.ui' },
    { from: 'catalog.modal.embed.routes', to: 'catalog.versioning' },
    { from: 'catalog.modal.embed.routes', to: 'catalog.character.routes' },
    { from: 'catalog.modal.embed.routes', to: 'catalog.lore.domain' },
    { from: 'catalog.modal.embed.routes', to: 'catalog.lore.routes' },
    { from: 'catalog.modal.embed.client', to: 'catalog.modal.contracts' },
    { from: 'catalog.modal.embed.client', to: 'catalog.modal.embed.protocol' },
    { from: 'catalog.modal.embed.client', to: 'catalog.modal.embed.routes' },
    { from: 'catalog.modal.server', to: 'catalog.versioning' },
    { from: 'catalog.modal.server', to: 'catalog.character.domain' },
    { from: 'catalog.modal.server', to: 'catalog.character.routes' },
    { from: 'catalog.modal.server', to: 'catalog.character.query' },
    { from: 'catalog.modal.server', to: 'catalog.lore.domain' },
    { from: 'catalog.modal.server', to: 'catalog.lore.query' },
    { from: 'catalog.modal.ui', to: 'catalog.versioning' },
    { from: 'catalog.modal.ui', to: 'catalog.character.domain' },
    { from: 'catalog.modal.ui', to: 'catalog.character.routes' },
    { from: 'catalog.modal.ui', to: 'catalog.character.ui' },
    { from: 'catalog.modal.ui', to: 'catalog.lore.domain' },
    { from: 'catalog.modal.ui', to: 'catalog.lore.routes' },
    { from: 'catalog.modal.ui', to: 'catalog.terms.domain' },
    { from: 'catalog.modal.ui', to: 'catalog.terms.popover' },
    { from: 'catalog.modal.ui', to: 'catalog.terms.popover.markdown' },
    { from: 'catalog.modal.ui', to: 'catalog.applause.client' },
    { from: 'catalog.modal.ui', to: 'catalog.applause.ui' },
    { from: 'catalog.modal.ui', to: 'catalog.sharing.domain' },
    { from: 'catalog.modal.ui', to: 'catalog.sharing.ui' },
    { from: 'catalog.modal.ui', to: 'catalog.preferences.client' },
    { from: 'catalog.modal.ui', to: 'catalog.preferences.domain' },
    { from: 'catalog.modal.ui', to: 'catalog.preferences.ui' },
    { from: 'catalog.modal.ui', to: 'catalog.modal.contracts' },
    { from: 'catalog.modal.ui', to: 'catalog.modal.routes' },
    { from: 'catalog.modal.ui', to: 'catalog.modal.client' },
    { from: 'catalog.modal.ui', to: 'catalog.modal.loading' },
    { from: 'catalog.modal.ui', to: 'shared.ui' },

    { from: 'catalog.changelog.internal', to: 'catalog.versioning' },
    { from: 'catalog.changelog.internal', to: 'catalog.character.domain' },
    { from: 'catalog.changelog.internal', to: 'catalog-data.artifacts' },
    { from: 'catalog.changelog.server', to: 'catalog.versioning' },
    { from: 'catalog.changelog.server', to: 'catalog.data.server' },
    { from: 'catalog.changelog.server', to: 'catalog.changelog.internal' },
    { from: 'catalog.changelog.client', to: 'catalog.versioning' },
    { from: 'catalog.changelog.client', to: 'catalog.modal.contracts' },
    { from: 'catalog.changelog.client', to: 'catalog.modal.client' },
    { from: 'catalog.changelog.client', to: 'catalog.changelog.internal' },
    { from: 'catalog.changelog.client', to: 'catalog.changelog.modal-opening' },
    { from: 'catalog.changelog.ui', to: 'catalog.versioning' },
    { from: 'catalog.changelog.ui', to: 'catalog.character.routes' },
    { from: 'catalog.changelog.ui', to: 'catalog.character.ui' },
    { from: 'catalog.changelog.ui', to: 'catalog.changelog.internal' },
    { from: 'catalog.changelog.ui', to: 'catalog.changelog.client' },
    { from: 'catalog.changelog.ui', to: 'catalog.changelog.modal-opening' },
    { from: 'catalog.changelog.ui', to: 'shared.ui' },
    { from: 'catalog.changelog.modal-opening', to: 'catalog.character.domain' },
    { from: 'catalog.changelog.modal-opening', to: 'catalog.character.contracts' },
    { from: 'catalog.changelog.modal-opening', to: 'catalog.modal.contracts' },
    { from: 'catalog.changelog.modal-opening', to: 'catalog.modal.client' },
    { from: 'catalog.changelog.modal-opening', to: 'catalog.modal.routes' },
    { from: 'catalog.changelog.modal-opening', to: 'shared.ui' },

    { from: 'catalog.publishing.server', to: 'catalog.versioning' },
    { from: 'catalog.publishing.server', to: 'catalog.data.server' },
    { from: 'catalog.publishing.server', to: 'catalog.character.domain' },
    { from: 'catalog.publishing.server', to: 'catalog.character.routes' },
    { from: 'catalog.publishing.server', to: 'catalog.character.query' },
    { from: 'catalog.publishing.server', to: 'catalog.lore.domain' },
    { from: 'catalog.publishing.server', to: 'catalog.lore.routes' },
    { from: 'catalog.publishing.server', to: 'catalog.lore.query' },
    { from: 'catalog.publishing.server', to: 'catalog.terms.domain' },
    { from: 'catalog.publishing.server', to: 'catalog.sharing.server' },
    { from: 'catalog.publishing.server', to: 'platform.http.server' },
    { from: 'catalog.publishing.server', to: 'catalog.publishing.assets' },
    { from: 'catalog.publishing.server', to: 'catalog.publishing.metadata' },

    { from: 'catalog.sharing.modal-opening', to: 'catalog.sharing.domain' },
    { from: 'catalog.sharing.modal-opening', to: 'catalog.modal.contracts' },
    { from: 'catalog.sharing.modal-opening', to: 'catalog.modal.client' },

    { from: 'catalog.terms.popover.markdown', to: 'catalog.terms.domain' },
    { from: 'catalog.terms.popover.markdown', to: 'catalog.terms.popover' },
    { from: 'catalog.terms.popover.markdown', to: 'shared.ui' },

    { from: 'platform.http', to: 'shared.lib' },
    { from: 'platform.http.server', to: 'platform.http' },
    { from: 'platform.http.server', to: 'shared.lib' },
    { from: 'platform.redis', to: 'shared.lib' },
    { from: 'platform.redis.server', to: 'platform.redis' },
    { from: 'platform.redis.server', to: 'shared.lib' },
    { from: 'auth.config', to: 'shared.lib' },
    { from: 'auth.client', to: 'shared.lib' },
    { from: 'auth.ui', to: 'shared.lib' },
    { from: 'auth.session.server', to: 'auth.config' },
    { from: 'auth.session.server', to: 'platform.http' },
    { from: 'auth.session.server', to: 'shared.lib' },
    { from: 'auth.discord-oauth.server', to: 'auth.config' },
    { from: 'auth.discord-oauth.server', to: 'platform.http' },
    { from: 'auth.discord-oauth.server', to: 'platform.http.server' },
    { from: 'auth.discord-oauth.server', to: 'shared.lib' },
    { from: 'auth.embed-session.server', to: 'auth.session.server' },
    { from: 'auth.embed-session.server', to: 'platform.http' },
    { from: 'auth.embed-session.server', to: 'platform.http.server' },
    { from: 'auth.embed-session.server', to: 'platform.redis.server' },
    { from: 'auth.embed-session.server', to: 'shared.lib' },
    { from: 'auth.external-embed.server', to: 'auth.session.server' },
    { from: 'auth.external-embed.server', to: 'platform.http' },
    { from: 'auth.external-embed.server', to: 'platform.redis.server' },
    { from: 'auth.dpop-consumer.server', to: 'auth.session.server' },
    { from: 'auth.dpop-consumer.server', to: 'platform.http' },
    { from: 'auth.dpop-consumer.server', to: 'platform.redis.server' },
    { from: 'auth.server', to: 'auth.config' },
    { from: 'auth.server', to: 'auth.session.server' },
    { from: 'auth.server', to: 'auth.discord-oauth.server' },
    { from: 'auth.server.principal', to: 'auth.config' },
    { from: 'auth.server.principal', to: 'auth.session.server' },
    { from: 'auth.server.principal', to: 'auth.server' },
    { from: 'catalog.versioning', to: 'shared.lib' },
    { from: 'catalog.data.server', to: 'catalog.versioning' },
    { from: 'catalog.data.server', to: 'catalog.character.domain' },
    { from: 'catalog.data.server', to: 'catalog.lore.domain' },
    { from: 'catalog.data.server', to: 'catalog.fortune.domain' },
    { from: 'catalog.data.server', to: 'generated.catalog' },
    { from: 'catalog.character.domain', to: 'catalog.versioning' },
    { from: 'catalog.character.domain', to: 'shared.lib' },
    { from: 'catalog.character.routes', to: 'catalog.versioning' },
    { from: 'catalog.character.routes', to: 'catalog.character.domain' },
    { from: 'catalog.character.routes', to: 'shared.lib' },
    { from: 'catalog.character.query', to: 'catalog.versioning' },
    { from: 'catalog.character.query', to: 'catalog.data.server' },
    { from: 'catalog.character.query', to: 'catalog.character.domain' },
    { from: 'catalog.character.query', to: 'catalog.character.routes' },
    { from: 'catalog.character.query', to: 'platform.assets' },
    { from: 'catalog.character.query', to: 'shared.lib' },
    { from: 'catalog.character.contracts', to: 'catalog.character.domain' },
    { from: 'catalog.character.ui', to: 'catalog.versioning' },
    { from: 'catalog.character.ui', to: 'catalog.character.domain' },
    { from: 'catalog.character.ui', to: 'catalog.character.contracts' },
    { from: 'catalog.character.ui', to: 'shared.lib' },
    { from: 'catalog.lore.domain', to: 'catalog.versioning' },
    { from: 'catalog.lore.domain', to: 'shared.lib' },
    { from: 'catalog.lore.routes', to: 'catalog.versioning' },
    { from: 'catalog.lore.routes', to: 'catalog.lore.domain' },
    { from: 'catalog.lore.routes', to: 'shared.lib' },
    { from: 'catalog.lore.query', to: 'catalog.versioning' },
    { from: 'catalog.lore.query', to: 'catalog.data.server' },
    { from: 'catalog.lore.query', to: 'catalog.lore.domain' },
    { from: 'catalog.lore.query', to: 'catalog.lore.routes' },
    { from: 'catalog.lore.query', to: 'shared.lib' },
    { from: 'catalog.lore.ui', to: 'catalog.versioning' },
    { from: 'catalog.lore.ui', to: 'catalog.lore.domain' },
    { from: 'catalog.lore.ui', to: 'catalog.lore.routes' },
    { from: 'catalog.lore.ui', to: 'shared.ui' },
    { from: 'catalog.fortune.domain', to: 'catalog.versioning' },
    { from: 'catalog.fortune.domain', to: 'shared.lib' },
    { from: 'catalog.fortune.routes', to: 'catalog.versioning' },
    { from: 'catalog.fortune.routes', to: 'shared.lib' },
    { from: 'catalog.fortune.query', to: 'catalog.versioning' },
    { from: 'catalog.fortune.query', to: 'catalog.data.server' },
    { from: 'catalog.fortune.query', to: 'catalog.fortune.domain' },
    { from: 'catalog.fortune.query', to: 'catalog.fortune.routes' },
    { from: 'catalog.fortune.query', to: 'shared.lib' },
    { from: 'catalog.fortune.ui', to: 'catalog.versioning' },
    { from: 'catalog.fortune.ui', to: 'catalog.fortune.domain' },
    { from: 'catalog.fortune.ui', to: 'shared.ui' },
    { from: 'catalog.search', to: 'shared.lib' },
    { from: 'catalog.terms.domain', to: 'catalog.versioning' },
    { from: 'catalog.terms.domain', to: 'catalog.character.domain' },
    { from: 'catalog.terms.domain', to: 'catalog.character.routes' },
    { from: 'catalog.terms.domain', to: 'catalog.lore.domain' },
    { from: 'catalog.terms.domain', to: 'catalog.lore.routes' },
    { from: 'catalog.terms.domain', to: 'shared.lib' },
    { from: 'catalog.terms.index', to: 'catalog.versioning' },
    { from: 'catalog.terms.index', to: 'catalog.character.domain' },
    { from: 'catalog.terms.index', to: 'catalog.character.routes' },
    { from: 'catalog.terms.index', to: 'catalog.lore.domain' },
    { from: 'catalog.terms.index', to: 'catalog.lore.routes' },
    { from: 'catalog.terms.index', to: 'catalog.terms.domain' },
    { from: 'catalog.terms.index', to: 'shared.lib' },
    { from: 'catalog.terms.popover', to: 'catalog.versioning' },
    { from: 'catalog.terms.popover', to: 'catalog.character.domain' },
    { from: 'catalog.terms.popover', to: 'catalog.character.routes' },
    { from: 'catalog.terms.popover', to: 'catalog.lore.domain' },
    { from: 'catalog.terms.popover', to: 'catalog.lore.routes' },
    { from: 'catalog.terms.popover', to: 'catalog.terms.domain' },
    { from: 'catalog.terms.popover', to: 'shared.lib' },
    { from: 'catalog.terms.widget', to: 'catalog.terms.domain' },
    { from: 'catalog.terms.widget', to: 'catalog.terms.index' },
    { from: 'catalog.terms.widget', to: 'catalog.terms.popover' },
    { from: 'catalog.terms.widget', to: 'catalog.modal.embed.protocol' },
    { from: 'catalog.terms.widget', to: 'platform.embedded' },
    { from: 'catalog.applause.domain', to: 'catalog.character.domain' },
    { from: 'catalog.applause.domain', to: 'data.catalog.applause' },
    { from: 'catalog.applause.domain', to: 'shared.lib' },
    { from: 'catalog.applause.application', to: 'catalog.character.domain' },
    { from: 'catalog.applause.application', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.application', to: 'shared.lib' },
    { from: 'catalog.applause.protocol', to: 'catalog.character.domain' },
    { from: 'catalog.applause.protocol', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.protocol', to: 'shared.lib' },
    { from: 'catalog.applause.client', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.client', to: 'catalog.character.domain' },
    { from: 'catalog.applause.client', to: 'catalog.applause.application' },
    { from: 'catalog.applause.client', to: 'catalog.applause.protocol' },
    { from: 'catalog.applause.client', to: 'auth.client' },
    { from: 'catalog.applause.client', to: 'shared.lib' },
    { from: 'catalog.applause.ui', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.ui', to: 'catalog.character.domain' },
    { from: 'catalog.applause.ui', to: 'catalog.applause.application' },
    { from: 'catalog.applause.ui', to: 'catalog.applause.protocol' },
    { from: 'catalog.applause.ui', to: 'catalog.applause.client' },
    { from: 'catalog.applause.ui', to: 'auth.client' },
    { from: 'catalog.applause.ui', to: 'shared.lib' },
    { from: 'catalog.applause.embed', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.embed', to: 'catalog.character.domain' },
    { from: 'catalog.applause.embed', to: 'catalog.applause.application' },
    { from: 'catalog.applause.embed', to: 'catalog.applause.protocol' },
    { from: 'catalog.applause.embed', to: 'catalog.applause.client' },
    { from: 'catalog.applause.embed', to: 'catalog.applause.ui' },
    { from: 'catalog.applause.embed', to: 'auth.client' },
    { from: 'catalog.applause.embed', to: 'shared.lib' },
    { from: 'catalog.applause.server', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.server', to: 'catalog.character.domain' },
    { from: 'catalog.applause.server', to: 'catalog.applause.application' },
    { from: 'catalog.applause.server', to: 'catalog.applause.protocol' },
    { from: 'catalog.applause.server', to: 'auth.server.principal' },
    { from: 'catalog.applause.server', to: 'auth.server' },
    { from: 'catalog.applause.server', to: 'auth.dpop-consumer.server' },
    { from: 'catalog.applause.server', to: 'shared-auth.dpop-consumer-server' },
    { from: 'catalog.applause.server', to: 'platform.http' },
    { from: 'catalog.applause.server', to: 'platform.http.server' },
    { from: 'catalog.applause.server', to: 'platform.redis.server' },
    { from: 'catalog.applause.server', to: 'catalog.applause.server.redis.scripts' },
    { from: 'catalog.applause.server', to: 'shared.lib' },
    { from: 'catalog.applause.build', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.build', to: 'catalog.applause.server.redis.scripts' },
    { from: 'catalog.applause.server.redis.scripts', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.widget', to: 'catalog.applause.domain' },
    { from: 'catalog.applause.widget', to: 'catalog.applause.protocol' },
    { from: 'catalog.applause.widget', to: 'platform.embedded' },
    { from: 'catalog.sharing.domain', to: 'catalog.versioning' },
    { from: 'catalog.sharing.domain', to: 'catalog.character.domain' },
    { from: 'catalog.sharing.domain', to: 'catalog.character.routes' },
    { from: 'catalog.sharing.domain', to: 'catalog.lore.domain' },
    { from: 'catalog.sharing.domain', to: 'catalog.lore.routes' },
    { from: 'catalog.sharing.domain', to: 'shared.lib' },
    { from: 'catalog.sharing.client', to: 'catalog.versioning' },
    { from: 'catalog.sharing.client', to: 'catalog.character.domain' },
    { from: 'catalog.sharing.client', to: 'catalog.character.routes' },
    { from: 'catalog.sharing.client', to: 'catalog.lore.domain' },
    { from: 'catalog.sharing.client', to: 'catalog.lore.routes' },
    { from: 'catalog.sharing.client', to: 'catalog.sharing.domain' },
    { from: 'catalog.sharing.client', to: 'shared.lib' },
    { from: 'catalog.sharing.ui', to: 'catalog.versioning' },
    { from: 'catalog.sharing.ui', to: 'catalog.character.domain' },
    { from: 'catalog.sharing.ui', to: 'catalog.character.routes' },
    { from: 'catalog.sharing.ui', to: 'catalog.lore.domain' },
    { from: 'catalog.sharing.ui', to: 'catalog.lore.routes' },
    { from: 'catalog.sharing.ui', to: 'catalog.sharing.domain' },
    { from: 'catalog.sharing.ui', to: 'catalog.sharing.client' },
    { from: 'catalog.sharing.ui', to: 'shared.lib' },
    { from: 'catalog.sharing.ui', to: 'catalog.publishing.metadata' },
    { from: 'catalog.sharing.server', to: 'catalog.versioning' },
    { from: 'catalog.sharing.server', to: 'catalog.character.domain' },
    { from: 'catalog.sharing.server', to: 'catalog.character.routes' },
    { from: 'catalog.sharing.server', to: 'catalog.character.query' },
    { from: 'catalog.sharing.server', to: 'catalog.lore.domain' },
    { from: 'catalog.sharing.server', to: 'catalog.lore.routes' },
    { from: 'catalog.sharing.server', to: 'catalog.lore.query' },
    { from: 'catalog.sharing.server', to: 'catalog.sharing.domain' },
    { from: 'catalog.sharing.server', to: 'platform.http' },
    { from: 'catalog.sharing.server', to: 'platform.http.server' },
    { from: 'catalog.sharing.server', to: 'platform.redis.server' },
    { from: 'catalog.sharing.server', to: 'shared.lib' },
    { from: 'catalog.sharing.server', to: 'catalog.publishing.metadata' },
    { from: 'generated.catalog', to: 'catalog.versioning' },
    { from: 'generated.catalog', to: 'catalog.character.domain' },
    { from: 'generated.catalog', to: 'catalog.lore.domain' },
    { from: 'generated.catalog', to: 'catalog.fortune.domain' },
  ],
};

const catalogPackageLocations: Readonly<Record<string, {
  sourceRoot: string;
  entryFile: string;
  additionalEntries?: PublicEntryDefinition['additionalEntries'];
}>> = {
  'catalog.modal.embed.protocol': {
    sourceRoot: 'packages/catalog/src/embed/protocol',
    entryFile: 'packages/catalog/src/embed/protocol/embed-messages.ts',
    additionalEntries: [
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-tavern.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-tavern',
      },
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-dymod/contracts.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts',
      },
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-dymod/markdown-link-policy.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-dymod/markdown-link-policy',
      },
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-dymod/resource-inspector.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-dymod/resource-inspector',
      },
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-dymod/tavern-projector.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector',
      },
      {
        entryFile: 'packages/catalog/src/embed/protocol/workshop-dymod/transport-verifier.ts',
        importPath: '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier',
      },
    ],
  },
  'catalog.versioning': {
    sourceRoot: 'packages/catalog/src/versioning',
    entryFile: 'packages/catalog/src/versioning/index.ts',
    additionalEntries: [
      {
        entryFile: 'packages/catalog/src/versioning/registry.ts',
        importPath: '@daoyuan/catalog/versioning/registry',
      },
      {
        entryFile: 'packages/catalog/src/versioning/policy.ts',
        importPath: '@daoyuan/catalog/versioning/policy',
      },
      {
        entryFile: 'packages/catalog/src/versioning/normalization.ts',
        importPath: '@daoyuan/catalog/versioning/normalization',
      },
      {
        entryFile: 'packages/catalog/src/versioning/core-version.ts',
        importPath: '@daoyuan/catalog/versioning/core-version',
      },
    ],
  },
  'catalog.character.domain': {
    sourceRoot: 'packages/catalog/src/character/domain',
    entryFile: 'packages/catalog/src/character/domain/index.ts',
  },
  'catalog.character.routes': {
    sourceRoot: 'packages/catalog/src/character/routes',
    entryFile: 'packages/catalog/src/character/routes/index.ts',
  },
  'catalog.lore.domain': {
    sourceRoot: 'packages/catalog/src/lore/domain',
    entryFile: 'packages/catalog/src/lore/domain/index.ts',
  },
  'catalog.lore.routes': {
    sourceRoot: 'packages/catalog/src/lore/routes',
    entryFile: 'packages/catalog/src/lore/routes/index.ts',
  },
  'catalog.fortune.domain': {
    sourceRoot: 'packages/catalog/src/fortune/domain',
    entryFile: 'packages/catalog/src/fortune/domain/index.ts',
  },
  'catalog.search': {
    sourceRoot: 'packages/catalog/src/search',
    entryFile: 'packages/catalog/src/search/index.ts',
    additionalEntries: [
      {
        entryFile: 'packages/catalog/src/search/search-contract.ts',
        importPath: '@daoyuan/catalog/search/contracts',
      },
      {
        entryFile: 'packages/catalog/src/search/substring-search.ts',
        importPath: '@daoyuan/catalog/search/substring',
      },
    ],
  },
  'catalog.terms.domain': {
    sourceRoot: 'packages/catalog/src/terms/domain',
    entryFile: 'packages/catalog/src/terms/domain/index.ts',
  },
  'catalog.terms.index': {
    sourceRoot: 'packages/catalog/src/terms/index',
    entryFile: 'packages/catalog/src/terms/index/index.ts',
  },
  'catalog.terms.popover': {
    sourceRoot: 'packages/catalog/src/terms/popover',
    entryFile: 'packages/catalog/src/terms/popover/index.ts',
  },
  'catalog.terms.popover.markdown': {
    sourceRoot: 'packages/catalog/src/terms/popover/markdown',
    entryFile: 'packages/catalog/src/terms/popover/markdown/index.ts',
  },
  'catalog.applause.domain': {
    sourceRoot: 'packages/catalog/src/applause/domain',
    entryFile: 'packages/catalog/src/applause/domain/index.ts',
    additionalEntries: [
      {
        entryFile: 'packages/catalog/src/applause/domain/contracts.ts',
        importPath: '@daoyuan/catalog/applause/domain/contracts',
      },
      {
        entryFile: 'packages/catalog/src/applause/domain/periods.ts',
        importPath: '@daoyuan/catalog/applause/domain/periods',
      },
      {
        entryFile: 'packages/catalog/src/applause/domain/ranking.ts',
        importPath: '@daoyuan/catalog/applause/domain/ranking',
      },
      {
        entryFile: 'packages/catalog/src/applause/domain/registry.ts',
        importPath: '@daoyuan/catalog/applause/domain/registry',
      },
    ],
  },
  'catalog.applause.protocol': {
    sourceRoot: 'packages/catalog/src/applause/protocol',
    entryFile: 'packages/catalog/src/applause/protocol/index.ts',
  },
};

const scriptsPackageLocations: Readonly<Record<string, {
  sourceRoot: string;
  entryFile: string;
  additionalEntries?: PublicEntryDefinition['additionalEntries'];
}>> = {
  'platform.embedded': {
    sourceRoot: 'apps/scripts/src/platform/embedded',
    entryFile: 'apps/scripts/src/platform/embedded/index.ts',
    additionalEntries: [{
      entryFile: 'apps/scripts/src/platform/embedded/loader.ts',
      importPath: '@/platform/embedded/loader',
    }],
  },
  'catalog.terms.widget': {
    sourceRoot: 'apps/scripts/src/modules/catalog/terms/widget',
    entryFile: 'apps/scripts/src/modules/catalog/terms/widget/index.ts',
  },
  'catalog.applause.widget': {
    sourceRoot: 'apps/scripts/src/modules/catalog/applause/widget',
    entryFile: 'apps/scripts/src/modules/catalog/applause/widget/index.ts',
  },
};

const uiEntryFiles = [
  'account-settings-dialog',
  'badge',
  'breadcrumb',
  'button',
  'checkbox',
  'dialog',
  'field',
  'input',
  'input-group',
  'label',
  'mobile-shell',
  'native-select',
  'navigation-menu',
  'popover',
  'select',
  'separator',
  'sheet',
  'textarea',
  'toggle',
  'toggle-group',
] as const;

const clientUiEntries = new Set<string>(uiEntryFiles);

const uiEntries: PublicEntryDefinition[] = [
  ...uiEntryFiles.map((name) => ({
    id: `ui.${name}`,
    sourceRoot: `packages/ui/src/components/${name}.tsx`,
    entryFile: `packages/ui/src/components/${name}.tsx`,
    importPath: `@daoyuan/ui/${name}`,
    runtimeKind: clientUiEntries.has(name) ? 'client' as const : 'browser-safe' as const,
  })),
  {
    id: 'ui.cn',
    sourceRoot: 'packages/ui/src/lib/cn.ts',
    entryFile: 'packages/ui/src/lib/cn.ts',
    importPath: '@daoyuan/ui/cn',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.image',
    sourceRoot: 'packages/ui/src/image/contracts.ts',
    entryFile: 'packages/ui/src/image/contracts.ts',
    importPath: '@daoyuan/ui/image',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.image-client',
    sourceRoot: 'packages/ui/src/image/client.tsx',
    entryFile: 'packages/ui/src/image/client.tsx',
    importPath: '@daoyuan/ui/image/client',
    runtimeKind: 'client',
  },
  {
    id: 'ui.image-components',
    sourceRoot: 'packages/ui/src/image/components.tsx',
    entryFile: 'packages/ui/src/image/components.tsx',
    importPath: '@daoyuan/ui/image/components',
    runtimeKind: 'client',
  },
  {
    id: 'ui.image-next',
    sourceRoot: 'packages/ui/src/image/next.ts',
    entryFile: 'packages/ui/src/image/next.ts',
    importPath: '@daoyuan/ui/image/next',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.tokens',
    sourceRoot: 'packages/ui/src/styles/tokens.css',
    entryFile: 'packages/ui/src/styles/tokens.css',
    importPath: '@daoyuan/ui/tokens.css',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.account-settings-dialog-styles',
    sourceRoot: 'packages/ui/src/styles/account-settings-dialog.css',
    entryFile: 'packages/ui/src/styles/account-settings-dialog.css',
    importPath: '@daoyuan/ui/account-settings-dialog.css',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.dialog-styles',
    sourceRoot: 'packages/ui/src/styles/dialog.css',
    entryFile: 'packages/ui/src/styles/dialog.css',
    importPath: '@daoyuan/ui/dialog.css',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'ui.mobile-shell-styles',
    sourceRoot: 'packages/ui/src/styles/mobile-shell.css',
    entryFile: 'packages/ui/src/styles/mobile-shell.css',
    importPath: '@daoyuan/ui/mobile-shell.css',
    runtimeKind: 'browser-safe',
  },
];

const schemaEntries: PublicEntryDefinition[] = [
  {
    id: 'schema.canonical-json',
    sourceRoot: 'packages/schema/src/canonical-json.ts',
    entryFile: 'packages/schema/src/canonical-json.ts',
    importPath: '@daoyuan/schema/canonical-json',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'schema.platform-provider',
    sourceRoot: 'packages/schema/src/platform-provider.ts',
    entryFile: 'packages/schema/src/platform-provider.ts',
    importPath: '@daoyuan/schema/platform-provider',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'schema.runtime-environment',
    sourceRoot: 'packages/schema/src/runtime-environment.ts',
    entryFile: 'packages/schema/src/runtime-environment.ts',
    importPath: '@daoyuan/schema/runtime-environment',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'schema.text',
    sourceRoot: 'packages/schema/src/text.ts',
    entryFile: 'packages/schema/src/text.ts',
    importPath: '@daoyuan/schema/text',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'schema.versioned-envelope',
    sourceRoot: 'packages/schema/src/versioned-envelope.ts',
    entryFile: 'packages/schema/src/versioned-envelope.ts',
    importPath: '@daoyuan/schema/versioned-envelope',
    runtimeKind: 'browser-safe',
  },
];

const searchEntries: PublicEntryDefinition[] = [
  {
    id: 'search.provider',
    sourceRoot: 'packages/search/src/provider.ts',
    entryFile: 'packages/search/src/provider.ts',
    importPath: '@daoyuan/search/provider',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'search.ranking',
    sourceRoot: 'packages/search/src/ranking.ts',
    entryFile: 'packages/search/src/ranking.ts',
    importPath: '@daoyuan/search/ranking',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'search.query',
    sourceRoot: 'packages/search/src/query.ts',
    entryFile: 'packages/search/src/query.ts',
    importPath: '@daoyuan/search/query',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'search.query-pinyin',
    sourceRoot: 'packages/search/src/query/pinyin.ts',
    entryFile: 'packages/search/src/query/pinyin.ts',
    importPath: '@daoyuan/search/query/pinyin',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'search.orama',
    sourceRoot: 'packages/search/src/orama.ts',
    entryFile: 'packages/search/src/orama.ts',
    importPath: '@daoyuan/search/orama',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'search.substring',
    sourceRoot: 'packages/search/src/substring.ts',
    entryFile: 'packages/search/src/substring.ts',
    importPath: '@daoyuan/search/substring',
    runtimeKind: 'browser-safe',
  },
];

const monitoringEntries: PublicEntryDefinition[] = [
  {
    id: 'monitoring.server',
    sourceRoot: 'packages/monitoring/src/server.ts',
    entryFile: 'packages/monitoring/src/server.ts',
    importPath: '@daoyuan/monitoring/server',
    runtimeKind: 'server',
  },
  {
    id: 'wiki.monitoring.server',
    sourceRoot: 'apps/wiki/src/modules/community-monitoring/server',
    entryFile: 'apps/wiki/src/modules/community-monitoring/server/index.ts',
    importPath: '@/modules/community-monitoring/server',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.monitoring.server',
    sourceRoot: 'apps/workshop/src/modules/monitoring/server',
    entryFile: 'apps/workshop/src/modules/monitoring/server/index.ts',
    importPath: '@/modules/monitoring/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/monitoring/server/enablement.ts',
        importPath: '@/modules/monitoring/server/enablement',
      },
      {
        entryFile:
          'apps/workshop/src/modules/monitoring/server/registry-readiness.ts',
        importPath: '@/modules/monitoring/server/registry-readiness',
      },
      {
        entryFile:
          'apps/workshop/src/modules/monitoring/server/readiness.ts',
        importPath: '@/modules/monitoring/server/readiness',
      },
    ],
    runtimeKind: 'server',
  },
];

const checkIpEntries: PublicEntryDefinition[] = [
  {
    id: 'check-ip.badge.server',
    sourceRoot: 'apps/check-ip/src/modules/ip-badge/server',
    entryFile: 'apps/check-ip/src/modules/ip-badge/server/index.ts',
    importPath: '@/modules/ip-badge/server',
    runtimeKind: 'server',
  },
];

const sharedAuthEntries: PublicEntryDefinition[] = [
  {
    id: 'shared-auth.browser',
    sourceRoot: 'packages/auth/src/browser',
    entryFile: 'packages/auth/src/browser/index.ts',
    importPath: '@daoyuan/auth/browser',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'shared-auth.contracts',
    sourceRoot: 'packages/auth/src/contracts',
    entryFile: 'packages/auth/src/contracts/index.ts',
    importPath: '@daoyuan/auth/contracts',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'shared-auth.session-config',
    sourceRoot: 'packages/auth/src/session/config.ts',
    entryFile: 'packages/auth/src/session/config.ts',
    importPath: '@daoyuan/auth/session/config',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'shared-auth.session-server',
    sourceRoot: 'packages/auth/src/session/server',
    entryFile: 'packages/auth/src/session/server/index.ts',
    importPath: '@daoyuan/auth/session/server',
    runtimeKind: 'server',
  },
  {
    id: 'shared-auth.principal-server',
    sourceRoot: 'packages/auth/src/server/principal.ts',
    entryFile: 'packages/auth/src/server/principal.ts',
    importPath: '@daoyuan/auth/server/principal',
    runtimeKind: 'server',
  },
  {
    id: 'shared-auth.dpop-consumer-server',
    sourceRoot: 'packages/auth/src/server/dpop-consumer',
    entryFile: 'packages/auth/src/server/dpop-consumer/index.ts',
    importPath: '@daoyuan/auth/server/dpop-consumer',
    runtimeKind: 'server',
  },
];

const workshopEntries: PublicEntryDefinition[] = [
  {
    id: 'workshop.local-preview.resolver-wasm',
    sourceRoot: 'apps/workshop/generated/resolver',
    entryFile: 'apps/workshop/generated/resolver/workshop_resolver.js',
    importPath: '#resolver-wasm',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.access.server',
    sourceRoot: 'apps/workshop/src/modules/access/server',
    entryFile: 'apps/workshop/src/modules/access/server/index.ts',
    importPath: '@/modules/access/server',
    additionalEntries: [
      {
        entryFile: 'apps/workshop/src/modules/access/server/provider.ts',
        importPath: '@/modules/access/server/provider',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.access.ui',
    sourceRoot: 'apps/workshop/src/modules/access/ui',
    entryFile: 'apps/workshop/src/modules/access/ui/index.ts',
    importPath: '@/modules/access/ui',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.assets.domain',
    sourceRoot: 'apps/workshop/src/modules/assets/domain',
    entryFile: 'apps/workshop/src/modules/assets/domain/index.ts',
    importPath: '@/modules/assets/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.assets.server',
    sourceRoot: 'apps/workshop/src/modules/assets/server',
    entryFile: 'apps/workshop/src/modules/assets/server/index.ts',
    importPath: '@/modules/assets/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/image-normalizer.ts',
        importPath: '@/modules/assets/server/image-normalizer',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/image-normalization-policy.ts',
        importPath:
          '@/modules/assets/server/image-normalization-policy',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/image-normalizer-contract.ts',
        importPath:
          '@/modules/assets/server/image-normalizer-contract',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/request-service.ts',
        importPath: '@/modules/assets/server/request-service',
      },
      {
        entryFile: 'apps/workshop/src/modules/assets/server/runtime.ts',
        importPath: '@/modules/assets/server/runtime',
      },
      {
        entryFile: 'apps/workshop/src/modules/assets/server/service.ts',
        importPath: '@/modules/assets/server/service',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.authoring.domain',
    sourceRoot: 'apps/workshop/src/modules/authoring/domain',
    entryFile: 'apps/workshop/src/modules/authoring/domain/index.ts',
    importPath: '@/modules/authoring/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/asset-mutations.ts',
        importPath: '@/modules/authoring/domain/asset-mutations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/contracts.ts',
        importPath: '@/modules/authoring/domain/contracts',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/dashboard.ts',
        importPath: '@/modules/authoring/domain/dashboard',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/dashboard-initial-state.ts',
        importPath:
          '@/modules/authoring/domain/dashboard-initial-state',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/draft-diff.ts',
        importPath: '@/modules/authoring/domain/draft-diff',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/editor-navigation.ts',
        importPath:
          '@/modules/authoring/domain/editor-navigation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/editor-read-model.ts',
        importPath:
          '@/modules/authoring/domain/editor-read-model',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/entry-mutations.ts',
        importPath:
          '@/modules/authoring/domain/entry-mutations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/resolution-preview.ts',
        importPath:
          '@/modules/authoring/domain/resolution-preview',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.authoring.server',
    sourceRoot: 'apps/workshop/src/modules/authoring/server',
    entryFile: 'apps/workshop/src/modules/authoring/server/index.ts',
    importPath: '@/modules/authoring/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/draft-diff.ts',
        importPath: '@/modules/authoring/server/draft-diff',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/draft-resolution-preview.ts',
        importPath: '@/modules/authoring/server/draft-resolution-preview',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/drizzle-draft-write.ts',
        importPath: '@/modules/authoring/server/drizzle-draft-write',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/read-model.ts',
        importPath: '@/modules/authoring/server/read-model',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/read-model-request-service.ts',
        importPath:
          '@/modules/authoring/server/read-model-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/request-service.ts',
        importPath: '@/modules/authoring/server/request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/rejected-revision.ts',
        importPath: '@/modules/authoring/server/rejected-revision',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/rejected-revision-review-runtime.ts',
        importPath:
          '@/modules/authoring/server/rejected-revision-review-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/rejected-revision-review-operational-runtime.ts',
        importPath:
          '@/modules/authoring/server/rejected-revision-review-operational-runtime',
      },
      {
        entryFile: 'apps/workshop/src/modules/authoring/server/runtime.ts',
        importPath: '@/modules/authoring/server/runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.authoring.ui',
    sourceRoot: 'apps/workshop/src/modules/authoring/ui',
    entryFile:
      'apps/workshop/src/modules/authoring/ui/state/workshop-history-tracker.tsx',
    importPath:
      '@/modules/authoring/ui/state/workshop-history-tracker',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/state/draft-editor-provider.tsx',
        importPath:
          '@/modules/authoring/ui/state/draft-editor-provider',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/state/draft-mutation-coordinator.ts',
        importPath:
          '@/modules/authoring/ui/state/draft-mutation-coordinator',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/create/PackageCreateForm.tsx',
        importPath:
          '@/modules/authoring/ui/create/PackageCreateForm',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/create/create.css',
        importPath:
          '@/modules/authoring/ui/create/create.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/dashboard/AuthoringDashboardData.tsx',
        importPath:
          '@/modules/authoring/ui/dashboard/AuthoringDashboardData',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/DraftEditorShell.tsx',
        importPath:
          '@/modules/authoring/ui/editor/DraftEditorShell',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/editor.css',
        importPath:
          '@/modules/authoring/ui/editor/editor.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/assets/AssetStylesWorkspace.tsx',
        importPath:
          '@/modules/authoring/ui/editor/assets/AssetStylesWorkspace',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/assets/assets.css',
        importPath:
          '@/modules/authoring/ui/editor/assets/assets.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/basic/BasicInformationForm.tsx',
        importPath:
          '@/modules/authoring/ui/editor/basic/BasicInformationForm',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/basic/basic.css',
        importPath:
          '@/modules/authoring/ui/editor/basic/basic.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/entries/EntryWorkspace.tsx',
        importPath:
          '@/modules/authoring/ui/editor/entries/EntryWorkspace',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/entries/entries.css',
        importPath:
          '@/modules/authoring/ui/editor/entries/entries.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/readme/ReadmeEditor.tsx',
        importPath:
          '@/modules/authoring/ui/editor/readme/ReadmeEditor',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/readme/readme.css',
        importPath:
          '@/modules/authoring/ui/editor/readme/readme.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/relations/RelationsEditor.tsx',
        importPath:
          '@/modules/authoring/ui/editor/relations/RelationsEditor',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/relations/relations.css',
        importPath:
          '@/modules/authoring/ui/editor/relations/relations.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/release/VersionSubmissionWorkspace.tsx',
        importPath:
          '@/modules/authoring/ui/editor/release/VersionSubmissionWorkspace',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/release/release.css',
        importPath:
          '@/modules/authoring/ui/editor/release/release.css',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.authoring.styles',
    sourceRoot:
      'apps/workshop/src/modules/authoring/ui/dashboard/dashboard.css',
    entryFile:
      'apps/workshop/src/modules/authoring/ui/dashboard/dashboard.css',
    importPath: '@/modules/authoring/ui/dashboard/dashboard.css',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.client-data',
    sourceRoot: 'apps/workshop/src/modules/client-data',
    entryFile: 'apps/workshop/src/modules/client-data/index.ts',
    importPath: '@/modules/client-data',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.local-preview.styles',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/local-preview.css',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/local-preview.css',
    importPath: '@/modules/local-preview/ui/local-preview.css',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.content.domain',
    sourceRoot: 'apps/workshop/src/modules/content/domain',
    entryFile: 'apps/workshop/src/modules/content/domain/index.ts',
    importPath: '@/modules/content/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/release-identity.ts',
        importPath: '@/modules/content/domain/release-identity',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.content.server',
    sourceRoot: 'apps/workshop/src/modules/content/server',
    entryFile: 'apps/workshop/src/modules/content/server/index.ts',
    importPath: '@/modules/content/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/content/server/drizzle-draft-slices.ts',
        importPath: '@/modules/content/server/drizzle-draft-slices',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.content-diff.domain',
    sourceRoot: 'apps/workshop/src/modules/content-diff/domain',
    entryFile: 'apps/workshop/src/modules/content-diff/domain/index.ts',
    importPath: '@/modules/content-diff/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.content-diff.server',
    sourceRoot: 'apps/workshop/src/modules/content-diff/server',
    entryFile: 'apps/workshop/src/modules/content-diff/server/index.ts',
    importPath: '@/modules/content-diff/server',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.dymod.domain',
    sourceRoot: 'apps/workshop/src/modules/dymod/domain',
    entryFile: 'apps/workshop/src/modules/dymod/domain/index.ts',
    importPath: '@/modules/dymod/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.dymod.server',
    sourceRoot: 'apps/workshop/src/modules/dymod/server',
    entryFile: 'apps/workshop/src/modules/dymod/server/index.ts',
    importPath: '@/modules/dymod/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/dymod/server/key-invariants.ts',
        importPath: '@/modules/dymod/server/key-invariants',
      },
      {
        entryFile:
          'apps/workshop/src/modules/dymod/server/public-key-registry.ts',
        importPath: '@/modules/dymod/server/public-key-registry',
      },
      {
        entryFile:
          'apps/workshop/src/modules/dymod/server/signing-config.ts',
        importPath: '@/modules/dymod/server/signing-config',
      },
      {
        entryFile:
          'apps/workshop/src/modules/dymod/server/published-key-preflight.ts',
        importPath: '@/modules/dymod/server/published-key-preflight',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.identity.domain',
    sourceRoot: 'apps/workshop/src/modules/identity/domain',
    entryFile: 'apps/workshop/src/modules/identity/domain/index.ts',
    importPath: '@/modules/identity/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.administration.domain',
    sourceRoot: 'apps/workshop/src/modules/administration/domain',
    entryFile: 'apps/workshop/src/modules/administration/domain/index.ts',
    importPath: '@/modules/administration/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.administration.server',
    sourceRoot: 'apps/workshop/src/modules/administration/server',
    entryFile: 'apps/workshop/src/modules/administration/server/index.ts',
    importPath: '@/modules/administration/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/access-policy.ts',
        importPath: '@/modules/administration/server/access-policy',
      },
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/card-manifest.ts',
        importPath: '@/modules/administration/server/card-manifest',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.administration.routes',
    sourceRoot: 'apps/workshop/src/modules/administration/routes',
    entryFile: 'apps/workshop/src/modules/administration/routes/index.ts',
    importPath: '@/modules/administration/routes',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.administration.ui',
    sourceRoot: 'apps/workshop/src/modules/administration/ui',
    entryFile: 'apps/workshop/src/modules/administration/ui/index.ts',
    importPath: '@/modules/administration/ui',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.identity.server',
    sourceRoot: 'apps/workshop/src/modules/identity/server',
    entryFile: 'apps/workshop/src/modules/identity/server/index.ts',
    importPath: '@/modules/identity/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/identity/server/config.ts',
        importPath: '@/modules/identity/server/config',
      },
      {
        entryFile:
          'apps/workshop/src/modules/identity/server/profile-persistence.ts',
        importPath: '@/modules/identity/server/profile-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/identity/server/publisher-administration-request-service.ts',
        importPath:
          '@/modules/identity/server/publisher-administration-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/identity/server/publisher-administration-runtime.ts',
        importPath:
          '@/modules/identity/server/publisher-administration-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/identity/server/request-actor.ts',
        importPath: '@/modules/identity/server/request-actor',
      },
      {
        entryFile: 'apps/workshop/src/modules/identity/server/runtime.ts',
        importPath: '@/modules/identity/server/runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.local-preview.domain',
    sourceRoot: 'apps/workshop/src/modules/local-preview/domain',
    entryFile: 'apps/workshop/src/modules/local-preview/domain/index.ts',
    importPath: '@/modules/local-preview/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.worker',
    sourceRoot: 'apps/workshop/src/modules/local-preview/worker',
    entryFile: 'apps/workshop/src/modules/local-preview/worker/index.ts',
    importPath: '@/modules/local-preview/worker',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/worker/protocol.ts',
        importPath:
          '@/modules/local-preview/worker/protocol',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.client',
    sourceRoot: 'apps/workshop/src/modules/local-preview/client',
    entryFile: 'apps/workshop/src/modules/local-preview/client/index.ts',
    importPath: '@/modules/local-preview/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/preview-session-runtime.ts',
        importPath:
          '@/modules/local-preview/client/preview-session-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/private-artifact-fetch.ts',
        importPath:
          '@/modules/local-preview/client/private-artifact-fetch',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/tavern-apply-client.ts',
        importPath:
          '@/modules/local-preview/client/tavern-apply-client',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/tavern-action-error.ts',
        importPath:
          '@/modules/local-preview/client/tavern-action-error',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/tavern-bridge.ts',
        importPath:
          '@/modules/local-preview/client/tavern-bridge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/workshop-preview-errors.ts',
        importPath:
          '@/modules/local-preview/client/workshop-preview-errors',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/client/workshop-preview-session.ts',
        importPath:
          '@/modules/local-preview/client/workshop-preview-session',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.local-preview.view-model',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/view-model',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/view-model/index.ts',
    importPath: '@/modules/local-preview/ui/view-model',
    additionalEntries: [{
      entryFile:
        'apps/workshop/src/modules/local-preview/ui/view-model/empty-projection.ts',
      importPath:
        '@/modules/local-preview/ui/view-model/empty-projection',
    }],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.components',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/components',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/components/index.ts',
    importPath: '@/modules/local-preview/ui/components',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewGraphSurface.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewGraphSurface',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewUnifiedDiff.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.local-preview.session',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/session',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/session/index.ts',
    importPath: '@/modules/local-preview/ui/session',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewProvider.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewProvider',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewRegistryPages.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewRegistryPages',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewConsumerExactReleasePage.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewConsumerExactReleasePage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewConsumerPackagePage.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPackagePage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewConsumerPublisherPage.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPublisherPage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopTavernConnectionBadgeSlot.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopTavernConnectionBadgeSlot',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.local-preview.panel',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/panel',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/panel/index.ts',
    importPath: '@/modules/local-preview/ui/panel',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/panel/WorkshopPreviewFilePicker.tsx',
        importPath:
          '@/modules/local-preview/ui/panel/WorkshopPreviewFilePicker',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/panel/WorkshopPreviewGraphExplorer.tsx',
        importPath:
          '@/modules/local-preview/ui/panel/WorkshopPreviewGraphExplorer',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/panel/WorkshopPreviewPanel.tsx',
        importPath:
          '@/modules/local-preview/ui/panel/WorkshopPreviewPanel',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/panel/WorkshopTavernSnapshotPicker.tsx',
        importPath:
          '@/modules/local-preview/ui/panel/WorkshopTavernSnapshotPicker',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/panel/useEphemeralWorkshopPreviewFile.ts',
        importPath:
          '@/modules/local-preview/ui/panel/useEphemeralWorkshopPreviewFile',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.moderation.domain',
    sourceRoot: 'apps/workshop/src/modules/moderation/domain',
    entryFile: 'apps/workshop/src/modules/moderation/domain/index.ts',
    importPath: '@/modules/moderation/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.moderation.server',
    sourceRoot: 'apps/workshop/src/modules/moderation/server',
    entryFile: 'apps/workshop/src/modules/moderation/server/index.ts',
    importPath: '@/modules/moderation/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/governance-request-service.ts',
        importPath:
          '@/modules/moderation/server/governance-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/governance-runtime.ts',
        importPath: '@/modules/moderation/server/governance-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/release-request-service.ts',
        importPath:
          '@/modules/moderation/server/release-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/release-runtime.ts',
        importPath: '@/modules/moderation/server/release-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/request-service.ts',
        importPath: '@/modules/moderation/server/request-service',
      },
      {
        entryFile: 'apps/workshop/src/modules/moderation/server/runtime.ts',
        importPath: '@/modules/moderation/server/runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.publication.domain',
    sourceRoot: 'apps/workshop/src/modules/publication/domain',
    entryFile: 'apps/workshop/src/modules/publication/domain/index.ts',
    importPath: '@/modules/publication/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/browser-transport.ts',
        importPath:
          '@/modules/publication/domain/browser-transport',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/build-plan.ts',
        importPath:
          '@/modules/publication/domain/build-plan',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/release-publication.ts',
        importPath:
          '@/modules/publication/domain/release-publication',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/release-publication-input.ts',
        importPath:
          '@/modules/publication/domain/release-publication-input',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/release-authoring-snapshot.ts',
        importPath:
          '@/modules/publication/domain/release-authoring-snapshot',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/shared.ts',
        importPath: '@/modules/publication/domain/shared',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.publication.server',
    sourceRoot: 'apps/workshop/src/modules/publication/server',
    entryFile: 'apps/workshop/src/modules/publication/server/index.ts',
    importPath: '@/modules/publication/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/cleanup-runtime.ts',
        importPath: '@/modules/publication/server/cleanup-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/cleanup-service.ts',
        importPath: '@/modules/publication/server/cleanup-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/administration-runtime.ts',
        importPath: '@/modules/publication/server/administration-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/canonical.ts',
        importPath: '@/modules/publication/server/canonical',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/drizzle-persistence.ts',
        importPath: '@/modules/publication/server/drizzle-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/errors.ts',
        importPath: '@/modules/publication/server/errors',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/image-verifier.ts',
        importPath: '@/modules/publication/server/image-verifier',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/image-verifier-error.ts',
        importPath: '@/modules/publication/server/image-verifier-error',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/persistence.ts',
        importPath: '@/modules/publication/server/persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/publication-error.ts',
        importPath: '@/modules/publication/server/publication-error',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/release-projector.ts',
        importPath: '@/modules/publication/server/release-projector',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/runtime.ts',
        importPath: '@/modules/publication/server/runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/runtime-config.ts',
        importPath: '@/modules/publication/server/runtime-config',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/runtime-configuration.ts',
        importPath: '@/modules/publication/server/runtime-configuration',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/runtime-key-isolation.ts',
        importPath: '@/modules/publication/server/runtime-key-isolation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/request-orchestration-runtime.ts',
        importPath:
          '@/modules/publication/server/request-orchestration-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/registry-publication-runtime.ts',
        importPath:
          '@/modules/publication/server/registry-publication-runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.publication.workflow',
    sourceRoot: 'apps/workshop/src/modules/publication/workflow',
    entryFile: 'apps/workshop/src/modules/publication/workflow/index.ts',
    importPath: '@/modules/publication/workflow',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/dispatcher.ts',
        importPath: '@/modules/publication/workflow/dispatcher',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/dispatcher-core.ts',
        importPath: '@/modules/publication/workflow/dispatcher-core',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/operations.ts',
        importPath: '@/modules/publication/workflow/operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/orchestration.ts',
        importPath: '@/modules/publication/workflow/orchestration',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.registry.domain',
    sourceRoot: 'apps/workshop/src/modules/registry/domain',
    entryFile: 'apps/workshop/src/modules/registry/domain/index.ts',
    importPath: '@/modules/registry/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-common.ts',
        importPath: '@/modules/registry/domain/snapshot-common',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-descriptor.ts',
        importPath: '@/modules/registry/domain/snapshot-descriptor',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-verification.ts',
        importPath: '@/modules/registry/domain/snapshot-verification',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/contracts.ts',
        importPath: '@/modules/registry/domain/contracts',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/presentation.ts',
        importPath: '@/modules/registry/domain/presentation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/public-index-query.ts',
        importPath: '@/modules/registry/domain/public-index-query',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/release-document-presentation.ts',
        importPath:
          '@/modules/registry/domain/release-document-presentation',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/routes.ts',
        importPath: '@/modules/registry/domain/routes',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.registry.client',
    sourceRoot: 'apps/workshop/src/modules/registry/client',
    entryFile: 'apps/workshop/src/modules/registry/client/index.ts',
    importPath: '@/modules/registry/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/client/authenticated-resource-reader.ts',
        importPath:
          '@/modules/registry/client/authenticated-resource-reader',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/client/consumer-session.ts',
        importPath: '@/modules/registry/client/consumer-session',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.registry.server',
    sourceRoot: 'apps/workshop/src/modules/registry/server',
    entryFile: 'apps/workshop/src/modules/registry/server/index.ts',
    importPath: '@/modules/registry/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/artifact-download-runtime.ts',
        importPath:
          '@/modules/registry/server/artifact-download-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/artifact-download-metrics.ts',
        importPath:
          '@/modules/registry/server/artifact-download-metrics',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/download-ranking-runtime.ts',
        importPath:
          '@/modules/registry/server/download-ranking-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/download-rankings.ts',
        importPath:
          '@/modules/registry/server/download-rankings',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/drizzle-published-signing-key-id-reader.ts',
        importPath:
          '@/modules/registry/server/drizzle-published-signing-key-id-reader',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/drizzle-history-adoption.ts',
        importPath:
          '@/modules/registry/server/drizzle-history-adoption',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/history-adoption.ts',
        importPath:
          '@/modules/registry/server/history-adoption',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/governance/index.ts',
        importPath: '@/modules/registry/server/governance',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/materialized-runtime.ts',
        importPath: '@/modules/registry/server/materialized-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/materialized-public-reader.ts',
        importPath:
          '@/modules/registry/server/materialized-public-reader',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/private-artifact-signer-port.ts',
        importPath:
          '@/modules/registry/server/private-artifact-signer-port',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/publication/maintenance.ts',
        importPath:
          '@/modules/registry/server/publication/maintenance',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/publication/runtime.ts',
        importPath:
          '@/modules/registry/server/publication/runtime',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/runtime.ts',
        importPath: '@/modules/registry/server/runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.registry.ui',
    sourceRoot: 'apps/workshop/src/modules/registry/ui',
    entryFile: 'apps/workshop/src/modules/registry/ui/index.ts',
    importPath: '@/modules/registry/ui',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/ConsumerRegistryActionSlots.ts',
        importPath:
          '@/modules/registry/ui/ConsumerRegistryActionSlots',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/registry.css',
        importPath: '@/modules/registry/ui/registry.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/DirectoryFilters.tsx',
        importPath: '@/modules/registry/ui/DirectoryFilters',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/DirectoryPagination.tsx',
        importPath: '@/modules/registry/ui/DirectoryPagination',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PackageDirectory.tsx',
        importPath: '@/modules/registry/ui/PackageDirectory',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PackageTypeBadge.tsx',
        importPath: '@/modules/registry/ui/PackageTypeBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PublisherIdentity.tsx',
        importPath: '@/modules/registry/ui/PublisherIdentity',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PublisherProfile.tsx',
        importPath: '@/modules/registry/ui/PublisherProfile',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/RegistryBadge.tsx',
        importPath: '@/modules/registry/ui/RegistryBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/ReleaseHistory.tsx',
        importPath: '@/modules/registry/ui/ReleaseHistory',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/SafeReadme.tsx',
        importPath: '@/modules/registry/ui/SafeReadme',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.registry.ui.client',
    sourceRoot: 'apps/workshop/src/modules/registry/ui/client',
    entryFile: 'apps/workshop/src/modules/registry/ui/client/index.ts',
    importPath: '@/modules/registry/ui/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerDirectoryPage.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerDirectoryPage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerExactReleasePage.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerExactReleasePage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerMissingContent.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerMissingContent',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerNotFoundRecovery.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerNotFoundRecovery',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerPackagePage.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerPackagePage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerPublisherPage.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerPublisherPage',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.registry.session',
    sourceRoot: 'apps/workshop/src/modules/registry/ui/client/session',
    entryFile:
      'apps/workshop/src/modules/registry/ui/client/session/index.ts',
    importPath: '@/modules/registry/ui/client/session',
    additionalEntries: [{
      entryFile:
        'apps/workshop/src/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider.tsx',
      importPath:
        '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider',
    }],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.registry.server-ui',
    sourceRoot: 'apps/workshop/src/modules/registry/server-ui',
    entryFile: 'apps/workshop/src/modules/registry/server-ui/index.ts',
    importPath: '@/modules/registry/server-ui',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.resolution.domain',
    sourceRoot: 'apps/workshop/src/modules/resolution/domain',
    entryFile: 'apps/workshop/src/modules/resolution/domain/index.ts',
    importPath: '@/modules/resolution/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.resolution.server',
    sourceRoot: 'apps/workshop/src/modules/resolution/server',
    entryFile: 'apps/workshop/src/modules/resolution/server/index.ts',
    importPath: '@/modules/resolution/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/resolution/server/drizzle-trusted-package-catalog.ts',
        importPath:
          '@/modules/resolution/server/drizzle-trusted-package-catalog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/resolution/server/published-catalog.ts',
        importPath: '@/modules/resolution/server/published-catalog',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.review.domain',
    sourceRoot: 'apps/workshop/src/modules/review/domain',
    entryFile: 'apps/workshop/src/modules/review/domain/index.ts',
    importPath: '@/modules/review/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.review.server',
    sourceRoot: 'apps/workshop/src/modules/review/server',
    entryFile: 'apps/workshop/src/modules/review/server/index.ts',
    importPath: '@/modules/review/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/server/approval-publication.ts',
        importPath: '@/modules/review/server/approval-publication',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/legacy-publication.ts',
        importPath: '@/modules/review/server/legacy-publication',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/operational-runtime.ts',
        importPath: '@/modules/review/server/operational-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/publication-request-service.ts',
        importPath:
          '@/modules/review/server/publication-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/publication-request-runtime.ts',
        importPath:
          '@/modules/review/server/publication-request-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/publication-status-runtime.ts',
        importPath:
          '@/modules/review/server/publication-status-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/request-service.ts',
        importPath: '@/modules/review/server/request-service',
      },
      {
        entryFile: 'apps/workshop/src/modules/review/server/runtime.ts',
        importPath: '@/modules/review/server/runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.review.ui',
    sourceRoot: 'apps/workshop/src/modules/review/ui',
    entryFile: 'apps/workshop/src/modules/review/ui/index.ts',
    importPath: '@/modules/review/ui',
    additionalEntries: [
      {
        entryFile: 'apps/workshop/src/modules/review/ui/publication-http.ts',
        importPath: '@/modules/review/ui/publication-http',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewBadge.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewDiff.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewDiff',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.review.ui.data',
    sourceRoot: 'apps/workshop/src/modules/review/ui/data',
    entryFile: 'apps/workshop/src/modules/review/ui/data/index.ts',
    importPath: '@/modules/review/ui/data',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.review.ui.client',
    sourceRoot: 'apps/workshop/src/modules/review/ui/client',
    entryFile: 'apps/workshop/src/modules/review/ui/client/index.ts',
    importPath: '@/modules/review/ui/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/ReviewDiffCompact.tsx',
        importPath:
          '@/modules/review/ui/client/ReviewDiffCompact',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.shell.static-ui',
    sourceRoot: 'apps/workshop/src/modules/shell/static-ui',
    entryFile: 'apps/workshop/src/modules/shell/static-ui/index.ts',
    importPath: '@/modules/shell/static-ui',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/shell/static-ui/StatePanel.tsx',
        importPath: '@/modules/shell/static-ui/StatePanel',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.shell.ui',
    sourceRoot: 'apps/workshop/src/modules/shell/ui',
    entryFile: 'apps/workshop/src/modules/shell/ui/index.ts',
    importPath: '@/modules/shell/ui',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopOverlay.tsx',
        importPath: '@/modules/shell/ui/WorkshopOverlay',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/ConfirmDialog.tsx',
        importPath: '@/modules/shell/ui/ConfirmDialog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/HighRiskConfirmDialog.tsx',
        importPath: '@/modules/shell/ui/HighRiskConfirmDialog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopDataScopeBridge.tsx',
        importPath: '@/modules/shell/ui/WorkshopDataScopeBridge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopLoginAction.tsx',
        importPath: '@/modules/shell/ui/WorkshopLoginAction',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopNotice.tsx',
        importPath: '@/modules/shell/ui/WorkshopNotice',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/roving-focus.ts',
        importPath: '@/modules/shell/ui/roving-focus',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopShell.tsx',
        importPath: '@/modules/shell/ui/WorkshopShell',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopTavernConnectionBadge.tsx',
        importPath:
          '@/modules/shell/ui/WorkshopTavernConnectionBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/useWorkshopBrowserAuth.tsx',
        importPath: '@/modules/shell/ui/useWorkshopBrowserAuth',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/useWorkshopEmbedMode.tsx',
        importPath: '@/modules/shell/ui/useWorkshopEmbedMode',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.validation.domain',
    sourceRoot: 'apps/workshop/src/modules/validation/domain',
    entryFile: 'apps/workshop/src/modules/validation/domain/index.ts',
    importPath: '@/modules/validation/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/validation/domain/published-authoring-snapshot.ts',
        importPath:
          '@/modules/validation/domain/published-authoring-snapshot',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.validation.server',
    sourceRoot: 'apps/workshop/src/modules/validation/server',
    entryFile: 'apps/workshop/src/modules/validation/server/index.ts',
    importPath: '@/modules/validation/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/admission-error.ts',
        importPath: '@/modules/validation/server/admission-error',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/author-transport.ts',
        importPath: '@/modules/validation/server/author-transport',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/catalog.ts',
        importPath: '@/modules/validation/server/catalog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/canonical.ts',
        importPath: '@/modules/validation/server/canonical',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/active-ruleset.ts',
        importPath: '@/modules/validation/server/active-ruleset',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/execution-runtime.ts',
        importPath:
          '@/modules/validation/server/execution-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/published-catalog.ts',
        importPath: '@/modules/validation/server/published-catalog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/request-service.ts',
        importPath:
          '@/modules/validation/server/request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/runtime.ts',
        importPath: '@/modules/validation/server/runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/read-runtime.ts',
        importPath: '@/modules/validation/server/read-runtime',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.validation.workflow',
    sourceRoot: 'apps/workshop/src/modules/validation/workflow',
    entryFile: 'apps/workshop/src/modules/validation/workflow/index.ts',
    importPath: '@/modules/validation/workflow',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/validation/workflow/dispatcher.ts',
        importPath: '@/modules/validation/workflow/dispatcher',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/workflow/operations.ts',
        importPath: '@/modules/validation/workflow/operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/workflow/orchestration.ts',
        importPath: '@/modules/validation/workflow/orchestration',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.blob',
    sourceRoot: 'apps/workshop/src/platform/blob',
    entryFile: 'apps/workshop/src/platform/blob/index.ts',
    importPath: '@/platform/blob',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.blob.client',
    sourceRoot: 'apps/workshop/src/platform/blob/client',
    entryFile: 'apps/workshop/src/platform/blob/client/index.ts',
    importPath: '@/platform/blob/client',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.blob.server',
    sourceRoot: 'apps/workshop/src/platform/blob/server',
    entryFile: 'apps/workshop/src/platform/blob/server/index.ts',
    importPath: '@/platform/blob/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/errors.ts',
        importPath: '@/platform/blob/server/errors',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/runtime-config.ts',
        importPath: '@/platform/blob/server/runtime-config',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/vercel-blob-adapter.ts',
        importPath: '@/platform/blob/server/vercel-blob-adapter',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-blob-adapter.ts',
        importPath: '@/platform/blob/server/r2-blob-adapter',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-client-upload.ts',
        importPath: '@/platform/blob/server/r2-client-upload',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-presigner.ts',
        importPath: '@/platform/blob/server/r2-presigner',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-runtime-config.ts',
        importPath: '@/platform/blob/server/r2-runtime-config',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.image.client',
    sourceRoot: 'apps/workshop/src/platform/image/client',
    entryFile: 'apps/workshop/src/platform/image/client/index.ts',
    importPath: '#workshop/image',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.image.components',
    sourceRoot: 'apps/workshop/src/platform/image/components',
    entryFile: 'apps/workshop/src/platform/image/components/index.ts',
    importPath: '#workshop/image-components',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.providers.server',
    sourceRoot: 'apps/workshop/src/platform/providers',
    entryFile: 'apps/workshop/src/platform/providers/index.ts',
    importPath: '@/platform/providers',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/artifact-signer.ts',
        importPath: '#workshop/provider/artifact-signer',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/blob.ts',
        importPath: '#workshop/provider/blob',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/cache-headers.ts',
        importPath: '#workshop/provider/cache-headers',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/download-ranking-runtime.ts',
        importPath: '#workshop/provider/download-ranking-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/image.ts',
        importPath: '#workshop/provider/image',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/maintenance-targets.ts',
        importPath: '#workshop/provider/maintenance-targets',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/production-access.ts',
        importPath: '#workshop/provider/production-access',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/publication-workflow.ts',
        importPath: '#workshop/provider/publication-workflow',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/publication-workflow-status.ts',
        importPath: '#workshop/provider/publication-workflow-status',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/request-identity.ts',
        importPath: '#workshop/provider/request-identity',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/registry-fetch.ts',
        importPath: '#workshop/provider/registry-fetch',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/runtime-environment.ts',
        importPath: '#workshop/provider/runtime-environment',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/validation-workflow.ts',
        importPath: '#workshop/provider/validation-workflow',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/workflow-machine-route.ts',
        importPath: '#workshop/provider/workflow-machine-route',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/workflows/publication.ts',
        importPath:
          '@/platform/providers/cloudflare/workflows/publication',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/workflows/validation.ts',
        importPath:
          '@/platform/providers/cloudflare/workflows/validation',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/vercel/maintenance-targets.ts',
        importPath:
          '@/platform/providers/vercel/maintenance-targets',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/vercel/artifact-signer.ts',
        importPath:
          '@/platform/providers/vercel/artifact-signer',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/vercel/production-access.ts',
        importPath:
          '@/platform/providers/vercel/production-access',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.providers.client',
    sourceRoot: 'apps/workshop/src/platform/providers/client',
    entryFile: 'apps/workshop/src/platform/providers/client/index.ts',
    importPath: '@/platform/providers/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/providers/client/cloudflare/client-upload.ts',
        importPath: '#workshop/provider/client-upload',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.database.schema',
    sourceRoot: 'apps/workshop/src/platform/database/schema',
    entryFile: 'apps/workshop/src/platform/database/schema/index.ts',
    importPath: '@/platform/database/schema',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.database.server',
    sourceRoot: 'apps/workshop/src/platform/database/server',
    entryFile: 'apps/workshop/src/platform/database/server/index.ts',
    importPath: '@/platform/database/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/database/server/client.ts',
        importPath: '@/platform/database/server/client',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/server/runtime-config.ts',
        importPath: '@/platform/database/server/runtime-config',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.runtime-environment',
    sourceRoot: 'apps/workshop/src/platform/runtime-environment',
    entryFile: 'apps/workshop/src/platform/runtime-environment/index.ts',
    importPath: '@/platform/runtime-environment',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.browser-json',
    sourceRoot: 'apps/workshop/src/platform/browser-json',
    entryFile: 'apps/workshop/src/platform/browser-json/index.ts',
    importPath: '@/platform/browser-json',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.browser-timers',
    sourceRoot: 'apps/workshop/src/platform/browser',
    entryFile: 'apps/workshop/src/platform/browser/timers.ts',
    importPath: '@/platform/browser/timers',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.maintenance',
    sourceRoot: 'apps/workshop/src/platform/maintenance',
    entryFile: 'apps/workshop/src/platform/maintenance/index.ts',
    importPath: '@/platform/maintenance',
    runtimeKind: 'browser-safe',
  },
];

function wikiPath(value: string): string {
  return value.startsWith('src/') ? `apps/wiki/${value}` : value;
}

const migratedPublicEntries = legacyModuleBoundaryConfig.publicEntries
  .filter((entry) => entry.id !== 'shared.lib')
  .map((entry): PublicEntryDefinition => {
    const catalogLocation = catalogPackageLocations[entry.id];
    if (catalogLocation) return { ...entry, ...catalogLocation };
    const scriptsLocation = scriptsPackageLocations[entry.id];
    if (scriptsLocation) return { ...entry, ...scriptsLocation };
    if (entry.id === 'catalog.data.server') {
      return {
        ...entry,
        sourceRoot: 'packages/catalog-data/src/server',
        entryFile: 'packages/catalog-data/src/server/index.ts',
      };
    }
    return {
      ...entry,
      sourceRoot: wikiPath(entry.sourceRoot),
      entryFile: wikiPath(entry.entryFile),
      additionalEntries: entry.additionalEntries?.map((additionalEntry) => ({
        ...additionalEntry,
        entryFile: wikiPath(additionalEntry.entryFile),
      })),
    };
  });

migratedPublicEntries.push({
  id: 'catalog.terms.ui',
  sourceRoot: 'apps/wiki/src/modules/catalog/terms/ui',
  entryFile: 'apps/wiki/src/modules/catalog/terms/ui/index.ts',
  importPath: '@/modules/catalog/terms/ui',
  runtimeKind: 'client',
});

migratedPublicEntries.push(
  {
    id: 'platform.analytics',
    sourceRoot: 'apps/wiki/src/platform/analytics',
    entryFile: 'apps/wiki/src/platform/analytics/config.ts',
    importPath: '@/platform/analytics/config',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'platform.assets',
    sourceRoot: 'apps/wiki/src/platform/assets',
    entryFile: 'apps/wiki/src/platform/assets/config.ts',
    importPath: '@/platform/assets/config',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'platform.fonts',
    sourceRoot: 'apps/wiki/src/platform/fonts',
    entryFile: 'apps/wiki/src/platform/fonts/config.ts',
    importPath: '@/platform/fonts/config',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'platform.image',
    sourceRoot: 'apps/wiki/src/platform/image',
    entryFile: 'apps/wiki/src/platform/image/index.ts',
    importPath: '@/platform/image',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'platform.image.client',
    sourceRoot: 'apps/wiki/src/platform/image/client',
    entryFile: 'apps/wiki/src/platform/image/client/index.ts',
    importPath: '@/platform/image/client',
    runtimeKind: 'client',
  },
  {
    id: 'platform.providers.server',
    sourceRoot: 'apps/wiki/src/platform/providers',
    entryFile: 'apps/wiki/src/platform/providers/index.ts',
    importPath: '@/platform/providers/server',
    additionalEntries: [
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/assets.ts',
        importPath: '#wiki/provider/assets',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/cache-headers.ts',
        importPath: '#wiki/provider/cache-headers',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/catalog-search.ts',
        importPath: '#wiki/provider/catalog-search',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/fonts.ts',
        importPath: '#wiki/provider/fonts',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/image-optimization.ts',
        importPath: '#wiki/provider/image-optimization',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/modal-route-boundary.ts',
        importPath: '#wiki/provider/modal-route-boundary',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/ranking-cache.ts',
        importPath: '#wiki/provider/ranking-cache',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/request-identity.ts',
        importPath: '#wiki/provider/request-identity',
      },
      {
        entryFile:
          'apps/wiki/src/platform/providers/cloudflare/zone-proxy.ts',
        importPath: '#wiki/provider/zone-proxy',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'platform.providers.client',
    sourceRoot: 'apps/wiki/src/platform/providers/client',
    entryFile:
      'apps/wiki/src/platform/providers/client/cloudflare/image.tsx',
    importPath: '#wiki/provider/image',
    runtimeKind: 'client',
  },
);

migratedPublicEntries.push(
  {
    id: 'catalog.client-data.domain',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/domain',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/domain/index.ts',
    importPath: '@/modules/catalog/client-data/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog.client-data.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/client',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/client/index.ts',
    importPath: '@/modules/catalog/client-data/client',
    additionalEntries: [
      {
        entryFile:
          'apps/wiki/src/modules/catalog/client-data/client/provider.tsx',
        importPath: '@/modules/catalog/client-data/client/provider',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'catalog.client-data.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/server',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/server/index.ts',
    importPath: '@/modules/catalog/client-data/server',
    runtimeKind: 'server',
  },
  {
    id: 'catalog.search.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/search/client',
    entryFile: 'apps/wiki/src/modules/catalog/search/client/provider.ts',
    importPath: '@/modules/catalog/search/client/provider',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/search/client/ranking.ts',
        importPath: '@/modules/catalog/search/client/ranking',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/search/client/use-catalog-search.ts',
        importPath: '@/modules/catalog/search/client/use-catalog-search',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'catalog.search.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/search/server',
    entryFile: 'apps/wiki/src/modules/catalog/search/server/index.ts',
    importPath: '@/modules/catalog/search/server',
    runtimeKind: 'server',
  },
  {
    id: 'catalog.lore.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/lore/client',
    entryFile: 'apps/wiki/src/modules/catalog/lore/client/index.ts',
    importPath: '@/modules/catalog/lore/client',
    runtimeKind: 'client',
  },
  {
    id: 'catalog.fortune.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/client',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/client/index.ts',
    importPath: '@/modules/catalog/fortune/client',
    runtimeKind: 'client',
  },
  {
    id: 'catalog.fortune.contracts',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/contracts',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/contracts/index.ts',
    importPath: '@/modules/catalog/fortune/contracts',
    runtimeKind: 'browser-safe',
  },
);

migratedPublicEntries.push(
  {
    id: 'scripts.workshop.tavern',
    sourceRoot: 'apps/scripts/src/modules/workshop/tavern',
    entryFile: 'apps/scripts/src/modules/workshop/tavern/index.ts',
    importPath: '@/modules/workshop/tavern',
    additionalEntries: [
      {
        entryFile: 'apps/scripts/src/modules/workshop/tavern/entrypoint/index.ts',
        importPath: '@/modules/workshop/tavern/entrypoint',
      },
      {
        entryFile: 'apps/scripts/src/modules/workshop/tavern/runtime/index.ts',
        importPath: '@/modules/workshop/tavern/runtime',
      },
    ],
    runtimeKind: 'widget',
  },
  {
    id: 'catalog-data.artifacts',
    sourceRoot: 'packages/catalog-data/src/artifacts.ts',
    entryFile: 'packages/catalog-data/src/artifacts.ts',
    importPath: '@daoyuan/catalog-data/artifacts',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog-data.search-metadata',
    sourceRoot: 'packages/catalog-data/generated/catalog/search-revisions.ts',
    entryFile: 'packages/catalog-data/generated/catalog/search-revisions.ts',
    importPath: '@daoyuan/catalog-data/search-metadata',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog-data.applause-registry',
    sourceRoot: 'packages/catalog-data/src/applause/applause-character-registry.ts',
    entryFile: 'packages/catalog-data/src/applause/applause-character-registry.ts',
    importPath: '@daoyuan/catalog-data/applause-registry',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog-data.paths',
    sourceRoot: 'packages/catalog-data/src/paths.ts',
    entryFile: 'packages/catalog-data/src/paths.ts',
    importPath: '@daoyuan/catalog-data/paths',
    runtimeKind: 'build',
  },
  {
    id: 'catalog-data.image-normalizer',
    sourceRoot: 'packages/catalog-data/src/images/image-normalizer.ts',
    entryFile: 'packages/catalog-data/src/images/image-normalizer.ts',
    importPath: '@daoyuan/catalog-data/image-normalizer',
    runtimeKind: 'server',
  },
  {
    id: 'catalog-data.term-summaries',
    sourceRoot: 'packages/catalog-data/src/terms/generate-term-summaries.ts',
    entryFile: 'packages/catalog-data/src/terms/generate-term-summaries.ts',
    importPath: '@daoyuan/catalog-data/term-summaries',
    runtimeKind: 'build',
  },
  {
    id: 'catalog-data.term-summary-contract',
    sourceRoot: 'packages/catalog-data/src/terms/term-summary-contract.ts',
    entryFile: 'packages/catalog-data/src/terms/term-summary-contract.ts',
    importPath: '@daoyuan/catalog-data/term-summary-contract',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog-data.term-summary-prompt',
    sourceRoot: 'packages/catalog-data/src/terms/term-summary-prompt.ts',
    entryFile: 'packages/catalog-data/src/terms/term-summary-prompt.ts',
    importPath: '@daoyuan/catalog-data/term-summary-prompt',
    runtimeKind: 'build',
  },
  {
    id: 'catalog-data.workshop-card-manifests',
    sourceRoot: 'packages/catalog-data/src/workshop/card-manifests',
    entryFile: 'packages/catalog-data/src/workshop/card-manifests/index.ts',
    importPath: '@daoyuan/catalog-data/workshop-card-manifests',
    runtimeKind: 'browser-safe',
  },
);

const migratedPrivateAreas = legacyModuleBoundaryConfig.privateAreas
  .filter((area) => area.id !== 'data.catalog.applause')
  .map((area): PrivateAreaDefinition => {
    if (area.id === 'generated.catalog') {
      return { ...area, sourceRoot: 'packages/catalog-data/generated/catalog' };
    }
    if (area.id === 'shared.testing') {
      return { ...area, sourceRoot: 'apps/wiki/src/shared/testing' };
    }
    return { ...area, sourceRoot: wikiPath(area.sourceRoot) };
  });

migratedPrivateAreas.push({
  id: 'generated.public',
  sourceRoot: 'packages/catalog-data/generated/public',
  runtimeKind: 'generated',
});

migratedPrivateAreas.push({
  id: 'catalog-data.workshop-card-manifest-build',
  sourceRoot: 'packages/catalog-data/src/workshop/card-manifests/build',
  runtimeKind: 'build',
});

const migratedTestSupportEntries = legacyModuleBoundaryConfig.testSupportEntries.map((entry) => ({
  ...entry,
  entryFile: wikiPath(entry.entryFile),
}));

migratedTestSupportEntries.push({
  id: 'workshop.test.pglite-database',
  entryFile: 'apps/workshop/tooling/testing/pglite-database.ts',
  importPath: '#test/pglite-database',
});

const knownIds = new Set([
  ...migratedPublicEntries.map(({ id }) => id),
  ...migratedPrivateAreas.map(({ id }) => id),
  ...uiEntries.map(({ id }) => id),
  ...schemaEntries.map(({ id }) => id),
  ...monitoringEntries.map(({ id }) => id),
  ...checkIpEntries.map(({ id }) => id),
  ...searchEntries.map(({ id }) => id),
  ...sharedAuthEntries.map(({ id }) => id),
  ...workshopEntries.map(({ id }) => id),
]);
const uiAllowedEdges = [...migratedPublicEntries, ...uiEntries].flatMap(({ id: from }) => (
  uiEntries.map(({ id: to }) => ({ from, to }))
));
const monitoringAllowedEdges: AllowedEntryEdge[] = [
  { from: 'monitoring.server', to: 'schema.runtime-environment' },
  { from: 'wiki.monitoring.server', to: 'catalog.applause.server' },
  { from: 'wiki.monitoring.server', to: 'platform.redis.server' },
  { from: 'workshop.monitoring.server', to: 'catalog.applause.protocol' },
  { from: 'workshop.monitoring.server', to: 'shared-auth.session-config' },
  { from: 'workshop.monitoring.server', to: 'workshop.blob' },
  { from: 'workshop.monitoring.server', to: 'workshop.blob.server' },
  { from: 'workshop.monitoring.server', to: 'workshop.database.server' },
  { from: 'workshop.monitoring.server', to: 'workshop.dymod.server' },
  { from: 'workshop.monitoring.server', to: 'workshop.publication.domain' },
  { from: 'workshop.monitoring.server', to: 'workshop.publication.server' },
  { from: 'workshop.monitoring.server', to: 'workshop.registry.domain' },
  { from: 'workshop.monitoring.server', to: 'workshop.registry.server' },
];
const termsUiAllowedEdges = [
  { from: 'catalog.character-detail.ui', to: 'catalog.terms.ui' },
  { from: 'catalog.modal.ui', to: 'catalog.terms.ui' },
  { from: 'catalog.terms.ui', to: 'catalog.terms.popover.markdown' },
  { from: 'catalog.terms.ui', to: 'shared.ui' },
];
const wikiCatalogClientDataAllowedEdges = [
  { from: 'catalog.client-data.domain', to: 'catalog.versioning' },
  { from: 'catalog.client-data.client', to: 'catalog.client-data.domain' },
  { from: 'catalog.client-data.client', to: 'catalog.versioning' },
  { from: 'catalog.client-data.server', to: 'catalog.client-data.domain' },
  { from: 'catalog.client-data.server', to: 'schema.canonical-json' },
  { from: 'catalog.gallery.contracts', to: 'catalog.versioning' },
  { from: 'catalog.lore.client', to: 'catalog.versioning' },
  { from: 'catalog.search.client', to: 'catalog.search' },
  { from: 'catalog.search.client', to: 'catalog.versioning' },
  { from: 'catalog.search.client', to: 'catalog-data.search-metadata' },
  { from: 'catalog.search.client', to: 'schema.canonical-json' },
  { from: 'catalog.search.client', to: 'search.orama' },
  { from: 'catalog.search.client', to: 'search.provider' },
  { from: 'catalog.search.client', to: 'search.ranking' },
  { from: 'catalog.search.client', to: 'search.substring' },
  { from: 'catalog.search.server', to: 'catalog.search' },
  { from: 'catalog.search.server', to: 'catalog.versioning' },
  { from: 'catalog.search.server', to: 'catalog-data.search-metadata' },
  { from: 'catalog.search.server', to: 'platform.providers.server' },
  { from: 'catalog.gallery.client', to: 'catalog.search.client' },
  { from: 'catalog.gallery.client', to: 'search.ranking' },
  { from: 'catalog.lore.client', to: 'catalog.search.client' },
  { from: 'catalog.fortune.contracts', to: 'catalog.versioning' },
  { from: 'catalog.fortune.contracts', to: 'catalog-data.artifacts' },
  { from: 'catalog.fortune.client', to: 'catalog.client-data.client' },
  { from: 'catalog.fortune.client', to: 'catalog.client-data.domain' },
  { from: 'catalog.fortune.client', to: 'catalog.versioning' },
  { from: 'catalog.fortune.query', to: 'catalog.client-data.domain' },
  { from: 'catalog.fortune.query', to: 'catalog.client-data.server' },
  { from: 'catalog.fortune.query', to: 'catalog.fortune.contracts' },
  { from: 'catalog.fortune.ui', to: 'catalog.fortune.client' },
  { from: 'catalog.fortune.ui', to: 'catalog.fortune.contracts' },
  { from: 'catalog.fortune.ui', to: 'catalog.search.client' },
  { from: 'catalog.fortune.ui', to: 'search.query' },
];
const catalogDataAllowedEdges = [
  { from: 'catalog.search', to: 'catalog.versioning' },
  { from: 'catalog.search', to: 'search.provider' },
  { from: 'catalog.search', to: 'search.ranking' },
  { from: 'catalog.search', to: 'search.query' },
  { from: 'catalog.search', to: 'search.substring' },
  { from: 'catalog.data.server', to: 'catalog-data.artifacts' },
  { from: 'catalog.data.server', to: 'catalog-data.search-metadata' },
  { from: 'catalog.data.server', to: 'catalog.search' },
  { from: 'catalog.data.server', to: 'catalog-data.term-summary-contract' },
  { from: 'catalog-data.artifacts', to: 'catalog.versioning' },
  { from: 'catalog-data.artifacts', to: 'catalog.character.domain' },
  { from: 'catalog-data.artifacts', to: 'catalog.lore.domain' },
  { from: 'catalog-data.applause-registry', to: 'catalog.applause.domain' },
  { from: 'catalog-data.applause-registry', to: 'catalog.versioning' },
  { from: 'catalog-data.applause-registry', to: 'catalog.character.domain' },
  { from: 'catalog-data.search-metadata', to: 'catalog.versioning' },
  { from: 'workshop.assets.server', to: 'catalog-data.image-normalizer' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.artifacts' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.paths' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.term-summary-prompt' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.term-summary-contract' },
  { from: 'catalog-data.term-summaries', to: 'catalog.versioning' },
  { from: 'catalog-data.term-summaries', to: 'catalog.character.domain' },
  { from: 'catalog-data.term-summaries', to: 'catalog.lore.domain' },
  { from: 'catalog-data.term-summaries', to: 'catalog.terms.index' },
  { from: 'catalog-data.term-summary-contract', to: 'catalog.versioning' },
  { from: 'catalog-data.term-summary-contract', to: 'schema.versioned-envelope' },
  { from: 'catalog-data.workshop-card-manifests', to: 'catalog.versioning' },
  {
    from: 'catalog-data.workshop-card-manifest-build',
    to: 'catalog-data.workshop-card-manifests',
  },
  {
    from: 'catalog-data.workshop-card-manifest-build',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'catalog-data.workshop-card-manifest-build', to: 'catalog.versioning' },
  { from: 'catalog-data.workshop-card-manifest-build', to: 'catalog-data.paths' },
  {
    from: 'workshop.resolution.domain',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.access.server', to: 'shared-auth.principal-server' },
  { from: 'workshop.access.server', to: 'shared-auth.session-server' },
  { from: 'workshop.access.ui', to: 'workshop.shell.ui' },
  { from: 'workshop.resolution.domain', to: 'catalog.versioning' },
  { from: 'workshop.resolution.domain', to: 'workshop.content.domain' },
  { from: 'workshop.review.domain', to: 'workshop.content.domain' },
  { from: 'workshop.review.domain', to: 'workshop.content-diff.domain' },
  { from: 'workshop.review.domain', to: 'workshop.identity.domain' },
  { from: 'workshop.review.domain', to: 'workshop.publication.domain' },
  { from: 'workshop.review.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.review.domain', to: 'workshop.validation.domain' },
  { from: 'workshop.review.server', to: 'workshop.assets.domain' },
  { from: 'workshop.review.server', to: 'workshop.content-diff.server' },
  { from: 'workshop.review.server', to: 'workshop.blob' },
  { from: 'workshop.review.server', to: 'workshop.blob.server' },
  { from: 'workshop.review.server', to: 'workshop.content.domain' },
  { from: 'workshop.review.server', to: 'workshop.database.schema' },
  { from: 'workshop.review.server', to: 'workshop.database.server' },
  { from: 'workshop.review.server', to: 'workshop.identity.domain' },
  { from: 'workshop.review.server', to: 'workshop.identity.server' },
  { from: 'workshop.review.server', to: 'workshop.publication.domain' },
  { from: 'workshop.review.server', to: 'workshop.publication.server' },
  { from: 'workshop.review.server', to: 'workshop.publication.workflow' },
  { from: 'workshop.review.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.review.server', to: 'workshop.review.domain' },
  { from: 'workshop.review.server', to: 'workshop.validation.domain' },
  { from: 'workshop.review.server', to: 'workshop.validation.server' },
  { from: 'workshop.validation.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.validation.domain', to: 'workshop.content.domain' },
  { from: 'workshop.validation.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.validation.server', to: 'workshop.assets.domain' },
  { from: 'workshop.validation.server', to: 'workshop.content.domain' },
  { from: 'workshop.validation.server', to: 'workshop.content.server' },
  {
    from: 'workshop.validation.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.validation.server', to: 'workshop.database.schema' },
  { from: 'workshop.validation.server', to: 'workshop.database.server' },
  { from: 'workshop.validation.server', to: 'workshop.identity.domain' },
  { from: 'workshop.validation.server', to: 'workshop.identity.server' },
  { from: 'workshop.validation.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.validation.server', to: 'workshop.validation.domain' },
  { from: 'workshop.validation.workflow', to: 'workshop.validation.domain' },
  { from: 'workshop.validation.workflow', to: 'workshop.validation.server' },
  { from: 'workshop.assets.domain', to: 'workshop.content.domain' },
  { from: 'workshop.assets.server', to: 'workshop.assets.domain' },
  { from: 'workshop.assets.server', to: 'workshop.authoring.server' },
  { from: 'workshop.assets.server', to: 'workshop.blob' },
  { from: 'workshop.assets.server', to: 'workshop.blob.server' },
  { from: 'workshop.assets.server', to: 'workshop.content.domain' },
  { from: 'workshop.assets.server', to: 'workshop.content.server' },
  { from: 'workshop.assets.server', to: 'workshop.database.schema' },
  { from: 'workshop.assets.server', to: 'workshop.database.server' },
  { from: 'workshop.assets.server', to: 'workshop.identity.domain' },
  { from: 'workshop.assets.server', to: 'workshop.identity.server' },
  { from: 'workshop.authoring.domain', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.identity.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.publication.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.review.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.authoring.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.browser-json' },
  { from: 'workshop.authoring.server', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.content-diff.server' },
  { from: 'workshop.authoring.server', to: 'workshop.content.server' },
  { from: 'workshop.authoring.server', to: 'workshop.identity.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.identity.server' },
  { from: 'workshop.authoring.server', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.database.schema' },
  { from: 'workshop.authoring.server', to: 'workshop.database.server' },
  { from: 'workshop.authoring.server', to: 'workshop.publication.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.publication.server' },
  { from: 'workshop.authoring.server', to: 'workshop.review.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.review.server' },
  { from: 'workshop.authoring.server', to: 'workshop.registry.server' },
  { from: 'workshop.authoring.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.resolution.server' },
  { from: 'workshop.authoring.server', to: 'workshop.validation.server' },
  { from: 'workshop.content-diff.server', to: 'workshop.database.schema' },
  { from: 'workshop.content-diff.domain', to: 'workshop.content.domain' },
  {
    from: 'workshop.content-diff.domain',
    to: 'schema.versioned-envelope',
  },
  { from: 'workshop.content-diff.server', to: 'workshop.content-diff.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.content.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.identity.server' },
  { from: 'workshop.content-diff.server', to: 'workshop.publication.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.ui', to: 'ui.badge' },
  { from: 'workshop.authoring.ui', to: 'ui.button' },
  { from: 'workshop.authoring.ui', to: 'ui.checkbox' },
  { from: 'workshop.authoring.ui', to: 'ui.field' },
  { from: 'workshop.authoring.ui', to: 'ui.input' },
  { from: 'workshop.authoring.ui', to: 'ui.mobile-shell' },
  { from: 'workshop.authoring.ui', to: 'ui.native-select' },
  { from: 'workshop.authoring.ui', to: 'ui.popover' },
  { from: 'workshop.authoring.ui', to: 'ui.select' },
  { from: 'workshop.authoring.ui', to: 'ui.separator' },
  { from: 'workshop.authoring.ui', to: 'ui.textarea' },
  { from: 'workshop.authoring.ui', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.authoring.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.client-data' },
  { from: 'workshop.authoring.ui', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.registry.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.ui.client' },
  { from: 'workshop.authoring.ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.shell.ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.image.client' },
  { from: 'workshop.authoring.ui', to: 'workshop.image.components' },
  { from: 'workshop.blob.server', to: 'workshop.blob' },
  { from: 'workshop.content.server', to: 'workshop.content.domain' },
  { from: 'workshop.content.server', to: 'workshop.database.schema' },
  { from: 'workshop.content.server', to: 'workshop.database.server' },
  { from: 'workshop.dymod.domain', to: 'workshop.content.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.assets.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.content.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.content.server' },
  { from: 'workshop.dymod.server', to: 'workshop.dymod.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.validation.domain' },
  { from: 'workshop.database.server', to: 'workshop.database.schema' },
  { from: 'workshop.identity.domain', to: 'workshop.content.domain' },
  { from: 'workshop.identity.domain', to: 'shared-auth.contracts' },
  { from: 'workshop.local-preview.domain', to: 'workshop.content.domain' },
  {
    from: 'workshop.local-preview.domain',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.local-preview.domain', to: 'workshop.registry.domain' },
  { from: 'workshop.local-preview.domain', to: 'workshop.resolution.domain' },
  {
    from: 'workshop.local-preview.domain',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.local-preview.client', to: 'workshop.local-preview.domain' },
  { from: 'workshop.local-preview.client', to: 'workshop.browser-timers' },
  { from: 'workshop.local-preview.client', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.local-preview.client', to: 'workshop.dymod.domain' },
  { from: 'workshop.local-preview.client', to: 'workshop.local-preview.worker' },
  { from: 'workshop.local-preview.client', to: 'workshop.registry.client' },
  { from: 'workshop.local-preview.client', to: 'workshop.registry.domain' },
  { from: 'workshop.local-preview.client', to: 'workshop.shell.ui' },
  { from: 'workshop.local-preview.worker', to: 'schema.versioned-envelope' },
  { from: 'workshop.local-preview.worker', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.local-preview.worker', to: 'workshop.content.domain' },
  { from: 'workshop.local-preview.worker', to: 'workshop.local-preview.domain' },
  {
    from: 'workshop.local-preview.worker',
    to: 'workshop.local-preview.resolver-wasm',
  },
  {
    from: 'workshop.local-preview.worker',
    to: 'workshop.local-preview.view-model',
  },
  { from: 'workshop.local-preview.worker', to: 'workshop.registry.client' },
  { from: 'workshop.local-preview.worker', to: 'workshop.registry.domain' },
  {
    from: 'workshop.local-preview.view-model',
    to: 'workshop.local-preview.domain',
  },
  { from: 'workshop.local-preview.session', to: 'workshop.local-preview.client' },
  { from: 'workshop.local-preview.session', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.local-preview.session', to: 'shared-auth.browser' },
  { from: 'workshop.local-preview.session', to: 'shared-auth.contracts' },
  { from: 'workshop.local-preview.session', to: 'workshop.local-preview.worker' },
  {
    from: 'workshop.local-preview.session',
    to: 'workshop.local-preview.view-model',
  },
  { from: 'workshop.local-preview.session', to: 'workshop.registry.client' },
  { from: 'workshop.local-preview.session', to: 'workshop.registry.domain' },
  {
    from: 'workshop.local-preview.session',
    to: 'workshop.registry.session',
  },
  {
    from: 'workshop.local-preview.session',
    to: 'workshop.registry.ui.client',
  },
  { from: 'workshop.local-preview.session', to: 'workshop.registry.ui' },
  { from: 'workshop.local-preview.session', to: 'workshop.shell.ui' },
  { from: 'workshop.local-preview.components', to: 'workshop.local-preview.view-model' },
  { from: 'workshop.local-preview.components', to: 'ui.badge' },
  { from: 'workshop.local-preview.components', to: 'ui.button' },
  { from: 'workshop.local-preview.components', to: 'ui.cn' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.components' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.client' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.session' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.view-model' },
  { from: 'workshop.local-preview.panel', to: 'ui.badge' },
  { from: 'workshop.local-preview.panel', to: 'ui.button' },
  { from: 'workshop.local-preview.panel', to: 'ui.mobile-shell' },
  { from: 'workshop.local-preview.panel', to: 'workshop.shell.ui' },
  { from: 'workshop.administration.routes', to: 'workshop.content.domain' },
  { from: 'workshop.administration.routes', to: 'workshop.moderation.domain' },
  { from: 'workshop.administration.ui', to: 'ui.badge' },
  { from: 'workshop.administration.ui', to: 'ui.button' },
  { from: 'workshop.administration.ui', to: 'ui.field' },
  { from: 'workshop.administration.ui', to: 'ui.input' },
  { from: 'workshop.administration.ui', to: 'ui.native-select' },
  { from: 'workshop.administration.ui', to: 'ui.separator' },
  { from: 'workshop.administration.ui', to: 'ui.textarea' },
  { from: 'workshop.administration.ui', to: 'shared-auth.contracts' },
  { from: 'workshop.administration.ui', to: 'workshop.administration.domain' },
  { from: 'workshop.administration.ui', to: 'workshop.administration.routes' },
  { from: 'workshop.administration.ui', to: 'workshop.client-data' },
  { from: 'workshop.administration.ui', to: 'workshop.content.domain' },
  { from: 'workshop.administration.ui', to: 'workshop.identity.domain' },
  { from: 'workshop.administration.ui', to: 'workshop.moderation.domain' },
  { from: 'workshop.administration.ui', to: 'workshop.shell.ui' },
  {
    from: 'workshop.administration.domain',
    to: 'catalog-data.workshop-card-manifests',
  },
  {
    from: 'workshop.administration.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  {
    from: 'workshop.administration.server',
    to: 'workshop.administration.domain',
  },
  { from: 'workshop.administration.server', to: 'workshop.identity.domain' },
  { from: 'workshop.administration.server', to: 'workshop.identity.server' },
  { from: 'workshop.identity.server', to: 'workshop.identity.domain' },
  { from: 'workshop.identity.server', to: 'workshop.content.domain' },
  { from: 'workshop.identity.server', to: 'workshop.database.schema' },
  { from: 'workshop.identity.server', to: 'workshop.database.server' },
  { from: 'workshop.identity.server', to: 'shared-auth.contracts' },
  { from: 'workshop.identity.server', to: 'shared-auth.principal-server' },
  { from: 'workshop.identity.server', to: 'shared-auth.session-config' },
  { from: 'workshop.identity.server', to: 'shared-auth.session-server' },
  { from: 'workshop.moderation.domain', to: 'workshop.content.domain' },
  { from: 'workshop.moderation.domain', to: 'workshop.identity.domain' },
  { from: 'workshop.moderation.server', to: 'workshop.database.schema' },
  { from: 'workshop.moderation.server', to: 'workshop.database.server' },
  { from: 'workshop.moderation.server', to: 'workshop.identity.domain' },
  { from: 'workshop.moderation.server', to: 'workshop.registry.server' },
  { from: 'workshop.moderation.server', to: 'workshop.identity.server' },
  { from: 'workshop.moderation.server', to: 'workshop.moderation.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.content.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.validation.domain' },
  { from: 'workshop.publication.server', to: 'shared-auth.session-config' },
  { from: 'workshop.publication.server', to: 'workshop.assets.domain' },
  { from: 'workshop.publication.server', to: 'workshop.blob' },
  { from: 'workshop.publication.server', to: 'workshop.blob.server' },
  { from: 'workshop.publication.server', to: 'workshop.content.domain' },
  { from: 'workshop.publication.server', to: 'workshop.database.schema' },
  { from: 'workshop.publication.server', to: 'workshop.database.server' },
  { from: 'workshop.publication.server', to: 'workshop.dymod.domain' },
  { from: 'workshop.publication.server', to: 'workshop.dymod.server' },
  { from: 'workshop.publication.server', to: 'workshop.identity.domain' },
  { from: 'workshop.publication.server', to: 'workshop.identity.server' },
  { from: 'workshop.publication.server', to: 'workshop.publication.domain' },
  { from: 'workshop.publication.server', to: 'workshop.registry.server' },
  { from: 'workshop.publication.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.publication.server', to: 'workshop.validation.domain' },
  { from: 'workshop.publication.server', to: 'workshop.validation.server' },
  { from: 'workshop.publication.workflow', to: 'workshop.publication.domain' },
  { from: 'workshop.publication.workflow', to: 'workshop.publication.server' },
  { from: 'workshop.publication.workflow', to: 'workshop.registry.server' },
  { from: 'workshop.registry.domain', to: 'workshop.content.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.publication.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.maintenance' },
  { from: 'workshop.registry.domain', to: 'schema.versioned-envelope' },
  {
    from: 'workshop.registry.domain',
    to: 'catalog-data.workshop-card-manifests',
  },
  {
    from: 'workshop.registry.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.registry.client', to: 'schema.versioned-envelope' },
  { from: 'workshop.registry.client', to: 'workshop.browser-timers' },
  { from: 'workshop.registry.client', to: 'workshop.dymod.domain' },
  { from: 'workshop.registry.client', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.server', to: 'workshop.blob' },
  { from: 'workshop.registry.server', to: 'workshop.blob.server' },
  { from: 'workshop.registry.server', to: 'catalog.applause.protocol' },
  { from: 'workshop.registry.server', to: 'schema.canonical-json' },
  { from: 'workshop.registry.server', to: 'shared-auth.dpop-consumer-server' },
  { from: 'workshop.registry.server', to: 'shared-auth.principal-server' },
  { from: 'workshop.registry.server', to: 'shared-auth.session-config' },
  { from: 'workshop.registry.server', to: 'shared-auth.session-server' },
  { from: 'workshop.registry.server', to: 'workshop.content.domain' },
  { from: 'workshop.registry.server', to: 'workshop.database.schema' },
  { from: 'workshop.registry.server', to: 'workshop.database.server' },
  { from: 'workshop.registry.server', to: 'workshop.dymod.server' },
  { from: 'workshop.registry.server', to: 'workshop.identity.server' },
  { from: 'workshop.registry.server', to: 'workshop.publication.domain' },
  { from: 'workshop.registry.server', to: 'workshop.publication.server' },
  { from: 'workshop.registry.server', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.server', to: 'workshop.validation.domain' },
  { from: 'workshop.registry.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.registry.ui', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.ui', to: 'workshop.image.client' },
  { from: 'workshop.registry.ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.registry.ui.client', to: 'ui.badge' },
  { from: 'workshop.registry.ui.client', to: 'ui.mobile-shell' },
  { from: 'workshop.registry.ui.client', to: 'workshop.shell.ui' },
  {
    from: 'workshop.registry.ui.client',
    to: 'workshop.local-preview.session',
  },
  {
    from: 'workshop.registry.ui.client',
    to: 'workshop.local-preview.worker',
  },
  { from: 'workshop.registry.ui.client', to: 'workshop.registry.client' },
  { from: 'workshop.registry.ui.client', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.ui.client', to: 'workshop.registry.session' },
  { from: 'workshop.registry.ui.client', to: 'workshop.registry.ui' },
  { from: 'workshop.registry.ui.client', to: 'workshop.shell.static-ui' },
  { from: 'workshop.registry.session', to: 'workshop.registry.client' },
  { from: 'workshop.registry.session', to: 'workshop.shell.ui' },
  { from: 'workshop.registry.server-ui', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.server-ui', to: 'workshop.registry.ui' },
  { from: 'workshop.registry.server-ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.resolution.server', to: 'workshop.database.schema' },
  {
    from: 'workshop.resolution.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.resolution.server', to: 'workshop.identity.server' },
  { from: 'workshop.resolution.server', to: 'workshop.publication.domain' },
  { from: 'workshop.resolution.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.review.server', to: 'workshop.resolution.server' },
  { from: 'workshop.review.ui', to: 'ui.badge' },
  { from: 'workshop.review.ui', to: 'ui.separator' },
  { from: 'workshop.review.ui', to: 'shared-auth.contracts' },
  { from: 'workshop.review.ui', to: 'workshop.content.domain' },
  { from: 'workshop.review.ui', to: 'workshop.publication.domain' },
  { from: 'workshop.review.ui', to: 'workshop.review.domain' },
  { from: 'workshop.review.ui', to: 'workshop.validation.domain' },
  { from: 'workshop.review.ui.data', to: 'workshop.client-data' },
  { from: 'workshop.review.ui.data', to: 'ui.button' },
  { from: 'workshop.review.ui.data', to: 'workshop.publication.domain' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.domain' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.ui' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.ui.client' },
  { from: 'workshop.review.ui.data', to: 'workshop.shell.ui' },
  { from: 'workshop.review.ui.client', to: 'ui.badge' },
  { from: 'workshop.review.ui.client', to: 'ui.button' },
  { from: 'workshop.review.ui.client', to: 'ui.dialog' },
  { from: 'workshop.review.ui.client', to: 'ui.field' },
  { from: 'workshop.review.ui.client', to: 'ui.input' },
  { from: 'workshop.review.ui.client', to: 'ui.native-select' },
  { from: 'workshop.review.ui.client', to: 'ui.separator' },
  { from: 'workshop.review.ui.client', to: 'ui.textarea' },
  { from: 'workshop.review.ui.client', to: 'workshop.client-data' },
  { from: 'workshop.review.ui.client', to: 'workshop.content.domain' },
  { from: 'workshop.review.ui.client', to: 'workshop.publication.domain' },
  { from: 'workshop.review.ui.client', to: 'workshop.review.domain' },
  { from: 'workshop.review.ui.client', to: 'workshop.review.ui' },
  { from: 'workshop.review.ui.client', to: 'workshop.shell.ui' },
  { from: 'workshop.shell.ui', to: 'shared-auth.contracts' },
  { from: 'workshop.shell.ui', to: 'shared-auth.browser' },
  { from: 'workshop.shell.ui', to: 'ui.account-settings-dialog' },
  { from: 'workshop.shell.ui', to: 'ui.badge' },
  { from: 'workshop.shell.ui', to: 'ui.button' },
  { from: 'workshop.shell.ui', to: 'ui.cn' },
  { from: 'workshop.shell.ui', to: 'ui.dialog' },
  { from: 'workshop.shell.ui', to: 'ui.mobile-shell' },
  { from: 'workshop.shell.ui', to: 'ui.sheet' },
  { from: 'workshop.shell.ui', to: 'workshop.client-data' },
  { from: 'workshop.shell.ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.validation.server', to: 'workshop.resolution.server' },
];
const workshopProviderAllowedEdges: AllowedEntryEdge[] = [
  { from: 'workshop.access.server', to: 'workshop.providers.server' },
  { from: 'workshop.assets.server', to: 'workshop.providers.server' },
  { from: 'workshop.authoring.server', to: 'workshop.blob' },
  { from: 'workshop.authoring.ui', to: 'workshop.providers.client' },
  { from: 'workshop.blob.server', to: 'workshop.blob.client' },
  { from: 'workshop.blob.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.database.server', to: 'workshop.providers.server' },
  { from: 'workshop.dymod.server', to: 'workshop.providers.server' },
  { from: 'workshop.image.client', to: 'ui.image' },
  { from: 'workshop.image.client', to: 'ui.image-next' },
  { from: 'workshop.image.components', to: 'ui.image-components' },
  { from: 'workshop.image.components', to: 'workshop.image.client' },
  { from: 'workshop.dymod.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.monitoring.server', to: 'workshop.providers.server' },
  { from: 'workshop.providers.client', to: 'workshop.blob.client' },
  { from: 'workshop.providers.server', to: 'workshop.access.server' },
  { from: 'workshop.providers.server', to: 'workshop.assets.domain' },
  { from: 'workshop.providers.server', to: 'workshop.assets.server' },
  { from: 'workshop.providers.server', to: 'workshop.blob.server' },
  { from: 'workshop.providers.server', to: 'workshop.maintenance' },
  { from: 'workshop.providers.server', to: 'workshop.publication.domain' },
  { from: 'workshop.providers.server', to: 'workshop.publication.server' },
  { from: 'workshop.providers.server', to: 'workshop.publication.workflow' },
  { from: 'workshop.providers.server', to: 'workshop.registry.domain' },
  { from: 'workshop.providers.server', to: 'workshop.registry.server' },
  { from: 'workshop.providers.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.providers.server', to: 'workshop.validation.domain' },
  { from: 'workshop.providers.server', to: 'workshop.validation.server' },
  { from: 'workshop.providers.server', to: 'workshop.validation.workflow' },
  { from: 'workshop.publication.server', to: 'workshop.providers.server' },
  { from: 'workshop.publication.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.registry.server', to: 'workshop.providers.server' },
  { from: 'workshop.review.server', to: 'workshop.providers.server' },
];
const wikiProviderAllowedEdges: AllowedEntryEdge[] = [
  { from: 'auth.discord-oauth.server', to: 'platform.providers.server' },
  { from: 'auth.server', to: 'platform.providers.server' },
  { from: 'catalog.applause.server', to: 'platform.providers.server' },
  { from: 'catalog.changelog.ui', to: 'platform.image.client' },
  { from: 'catalog.character-detail.ui', to: 'platform.image.client' },
  { from: 'catalog.character.ui', to: 'platform.image.client' },
  { from: 'catalog.gallery.ui', to: 'platform.image.client' },
  { from: 'catalog.modal.loading', to: 'platform.image.client' },
  { from: 'catalog.modal.ui', to: 'platform.image.client' },
  { from: 'catalog.character.query', to: 'platform.providers.server' },
  { from: 'catalog.publishing.server', to: 'platform.providers.server' },
  { from: 'catalog.publishing.server', to: 'platform.fonts' },
  { from: 'platform.http.server', to: 'platform.providers.server' },
  { from: 'platform.fonts', to: 'platform.assets' },
  { from: 'platform.image.client', to: 'platform.image' },
  { from: 'platform.image.client', to: 'platform.providers.client' },
  { from: 'platform.providers.client', to: 'platform.image' },
  { from: 'platform.providers.server', to: 'catalog.applause.server' },
  { from: 'platform.providers.server', to: 'catalog.data.server' },
  { from: 'platform.providers.server', to: 'catalog.search' },
  { from: 'platform.providers.server', to: 'catalog.versioning' },
  { from: 'platform.providers.server', to: 'catalog-data.search-metadata' },
  { from: 'platform.providers.server', to: 'platform.assets' },
  { from: 'platform.providers.server', to: 'platform.fonts' },
  { from: 'platform.providers.server', to: 'platform.http' },
  { from: 'platform.providers.server', to: 'platform.image' },
];
const searchAllowedEdges = [
  { from: 'shared.ui', to: 'search.query' },
  { from: 'catalog.terms.popover.markdown', to: 'search.query' },
  { from: 'search.provider', to: 'search.ranking' },
  { from: 'search.query-pinyin', to: 'search.query' },
  { from: 'search.orama', to: 'search.provider' },
  { from: 'search.orama', to: 'search.query' },
  { from: 'search.orama', to: 'search.query-pinyin' },
  { from: 'search.orama', to: 'search.ranking' },
  { from: 'search.substring', to: 'search.provider' },
  { from: 'search.substring', to: 'search.ranking' },
  { from: 'workshop.registry.domain', to: 'search.ranking' },
  { from: 'workshop.registry.domain', to: 'search.substring' },
];
const sharedAuthAllowedEdges = [
  {
    from: 'workshop.content.server',
    to: 'catalog.modal.embed.protocol',
  },
  {
    from: 'workshop.dymod.server',
    to: 'catalog.modal.embed.protocol',
  },
  {
    from: 'workshop.validation.server',
    to: 'catalog.modal.embed.protocol',
  },
  {
    from: 'scripts.workshop.tavern',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'scripts.workshop.tavern', to: 'platform.embedded' },
  { from: 'shared-auth.browser', to: 'shared-auth.contracts' },
  { from: 'auth.client', to: 'shared-auth.browser' },
  { from: 'auth.client', to: 'shared-auth.contracts' },
  { from: 'auth.embed-session.server', to: 'shared-auth.contracts' },
  { from: 'auth.discord-oauth.server', to: 'shared-auth.contracts' },
  { from: 'auth.external-embed.server', to: 'shared-auth.contracts' },
  { from: 'auth.dpop-consumer.server', to: 'shared-auth.contracts' },
  { from: 'auth.server', to: 'shared-auth.contracts' },
  { from: 'auth.session.server', to: 'shared-auth.contracts' },
  { from: 'auth.ui', to: 'shared-auth.contracts' },
  { from: 'catalog.applause.client', to: 'shared-auth.contracts' },
  { from: 'catalog.applause.ui', to: 'shared-auth.contracts' },
  { from: 'platform.embedded', to: 'shared-auth.contracts' },
  { from: 'shared-auth.session-server', to: 'shared-auth.contracts' },
  { from: 'shared-auth.session-server', to: 'shared-auth.session-config' },
  { from: 'shared-auth.principal-server', to: 'shared-auth.contracts' },
  { from: 'shared-auth.principal-server', to: 'shared-auth.session-config' },
  { from: 'shared-auth.principal-server', to: 'shared-auth.session-server' },
  { from: 'shared-auth.dpop-consumer-server', to: 'shared-auth.contracts' },
  { from: 'shared-auth.dpop-consumer-server', to: 'shared-auth.session-config' },
  { from: 'auth.dpop-consumer.server', to: 'shared-auth.dpop-consumer-server' },
  { from: 'auth.config', to: 'shared-auth.session-config' },
  { from: 'auth.session.server', to: 'shared-auth.session-server' },
  { from: 'auth.server.principal', to: 'shared-auth.contracts' },
  { from: 'auth.server.principal', to: 'shared-auth.principal-server' },
  { from: 'auth.server.principal', to: 'shared-auth.session-config' },
  { from: 'auth.server.principal', to: 'shared-auth.session-server' },
  { from: 'ui.account-settings-dialog', to: 'ui.cn' },
  { from: 'ui.account-settings-dialog', to: 'ui.dialog' },
];
const schemaAllowedEdges = [
  ...[
    ...migratedPublicEntries,
    ...migratedPrivateAreas,
    ...uiEntries,
    ...searchEntries,
    ...sharedAuthEntries,
    ...workshopEntries,
  ].flatMap(({ id: from }) => schemaEntries.map(({ id: to }) => ({ from, to }))),
  { from: 'schema.canonical-json', to: 'schema.text' },
];

export const moduleBoundaryConfig: ModuleBoundaryConfig = {
  srcTopLevelRoots: [
    'apps/check-ip/src/app',
    'apps/check-ip/src/modules',
    'apps/wiki/src/app',
    'apps/wiki/src/modules',
    'apps/wiki/src/platform',
    'apps/wiki/src/shared',
    'apps/scripts/src/app',
    'apps/scripts/src/modules',
    'apps/scripts/src/platform',
    'apps/workshop/generated',
    'apps/workshop/src/app',
    'apps/workshop/src/modules',
    'apps/workshop/src/platform',
    'packages/catalog/src',
    'packages/catalog-data/src',
    'packages/catalog-data/generated',
    'packages/auth/src',
    'packages/monitoring/src',
    'packages/schema/src',
    'packages/search/src',
    'packages/ui/src',
    'packages/config/testing',
  ],
  strictSourceRoots: [
    'apps/check-ip/src/modules',
    'apps/wiki/src/modules',
    'apps/wiki/src/platform',
    'apps/wiki/src/shared',
    'apps/scripts/src/modules',
    'apps/scripts/src/platform',
    'apps/workshop/generated',
    'apps/workshop/src/modules',
    'apps/workshop/src/platform',
    'packages/catalog/src',
    'packages/catalog-data/src/server',
    'packages/catalog-data/src/workshop/card-manifests',
    'packages/catalog-data/generated',
    'packages/auth/src',
    'packages/monitoring/src',
    'packages/schema/src',
    'packages/search/src',
    'packages/ui/src',
  ],
  acyclicModuleRoots: ['apps/workshop/src/modules'],
  retiredSourceRoots: legacyModuleBoundaryConfig.retiredSourceRoots.map((root) => `apps/wiki/${root}`),
  publicEntries: [
    ...migratedPublicEntries,
    ...schemaEntries,
    ...searchEntries,
    ...monitoringEntries,
    ...checkIpEntries,
    ...sharedAuthEntries,
    ...uiEntries,
    ...workshopEntries,
  ],
  privateAreas: migratedPrivateAreas,
  testSupportEntries: migratedTestSupportEntries,
  allowedEntryEdges: [
    ...legacyModuleBoundaryConfig.allowedEntryEdges.filter(({ from, to }) => (
      knownIds.has(from) && knownIds.has(to)
    )),
    ...uiAllowedEdges,
    ...monitoringAllowedEdges,
    ...termsUiAllowedEdges,
    ...wikiCatalogClientDataAllowedEdges,
    ...catalogDataAllowedEdges,
    ...workshopProviderAllowedEdges,
    ...wikiProviderAllowedEdges,
    ...searchAllowedEdges,
    ...sharedAuthAllowedEdges,
    ...schemaAllowedEdges,
  ],
};

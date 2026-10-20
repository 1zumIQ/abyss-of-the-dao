import { derivePackageEntries } from './package-entries.ts';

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

export type AllowedEntryFamily = {
  id: string;
  sourceIds: readonly string[];
  targetIds: readonly string[];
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
  allowedEntryFamilies: readonly AllowedEntryFamily[];
};

/**
 * Public entries, private areas and allowed edges are the registered boundary
 * contract of the repository. Entries whose location is defined by a package's
 * exports map are generated at module load from that package.json, so the
 * registered import surface cannot drift from what consumers can actually
 * import. App-owned entries (wiki, workshop, scripts modules, check-ip) and
 * curated edges have no package manifest to derive from and are listed here.
 */

const corePublicEntries: PublicEntryDefinition[] = [
  {
    id: 'platform.navigation',
    sourceRoot: 'apps/wiki/src/platform/navigation',
    entryFile: 'apps/wiki/src/platform/navigation/public-route.ts',
    importPath: '@/platform/navigation/public-route',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.navigation',
    sourceRoot: 'apps/workshop/src/platform/navigation',
    entryFile: 'apps/workshop/src/platform/navigation/public-page-route.ts',
    importPath: '@/platform/navigation/public-page-route',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'shared.ui',
    sourceRoot: 'apps/wiki/src/shared/ui',
    entryFile: 'apps/wiki/src/shared/ui/index.ts',
    importPath: '@/shared/ui',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/shared/ui/ActionDrawer.tsx',
        importPath: '@/shared/ui/ActionDrawer',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/CatalogResultsState.tsx',
        importPath: '@/shared/ui/CatalogResultsState',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/CatalogSearchControls.tsx',
        importPath: '@/shared/ui/CatalogSearchControls',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/grid-metrics.ts',
        importPath: '@/shared/ui/grid-metrics',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/LoadingSkeleton.tsx',
        importPath: '@/shared/ui/LoadingSkeleton',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/PillButton.tsx',
        importPath: '@/shared/ui/PillButton',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/SearchHighlight.tsx',
        importPath: '@/shared/ui/SearchHighlight',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/WikiMainNavigationLink.tsx',
        importPath: '@/shared/ui/WikiMainNavigationLink',
      },
      {
        entryFile: 'apps/wiki/src/shared/ui/useHydrated.ts',
        importPath: '@/shared/ui/useHydrated',
      },
    ],
    runtimeKind: 'client'
  },
  {
    id: 'platform.http',
    sourceRoot: 'apps/wiki/src/platform/http',
    entryFile: 'apps/wiki/src/platform/http/index.ts',
    importPath: '@/platform/http',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.http.server',
    sourceRoot: 'apps/wiki/src/platform/http/server',
    entryFile: 'apps/wiki/src/platform/http/server/index.ts',
    importPath: '@/platform/http/server',
    runtimeKind: 'server'
  },
  {
    id: 'platform.redis',
    sourceRoot: 'apps/wiki/src/platform/redis',
    entryFile: 'apps/wiki/src/platform/redis/index.ts',
    importPath: '@/platform/redis',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.redis.server',
    sourceRoot: 'apps/wiki/src/platform/redis/server',
    entryFile: 'apps/wiki/src/platform/redis/server/index.ts',
    importPath: '@/platform/redis/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.config',
    sourceRoot: 'apps/wiki/src/modules/auth/config',
    entryFile: 'apps/wiki/src/modules/auth/config/index.ts',
    importPath: '@/modules/auth/config',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'auth.client',
    sourceRoot: 'apps/wiki/src/modules/auth/client',
    entryFile: 'apps/wiki/src/modules/auth/client/index.ts',
    importPath: '@/modules/auth/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/auth/client/AuthProvider.tsx',
        importPath: '@/modules/auth/client/AuthProvider',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'auth.ui',
    sourceRoot: 'apps/wiki/src/modules/auth/ui',
    entryFile: 'apps/wiki/src/modules/auth/ui/index.ts',
    importPath: '@/modules/auth/ui',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/auth/ui/DiscordAuthDialogs.tsx',
        importPath: '@/modules/auth/ui/DiscordAuthDialogs',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'auth.session.server',
    sourceRoot: 'apps/wiki/src/modules/auth/session/server',
    entryFile: 'apps/wiki/src/modules/auth/session/server/index.ts',
    importPath: '@/modules/auth/session/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.discord-oauth.server',
    sourceRoot: 'apps/wiki/src/modules/auth/discord-oauth/server',
    entryFile: 'apps/wiki/src/modules/auth/discord-oauth/server/index.ts',
    importPath: '@/modules/auth/discord-oauth/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.embed-session.server',
    sourceRoot: 'apps/wiki/src/modules/auth/embed-session/server',
    entryFile: 'apps/wiki/src/modules/auth/embed-session/server/index.ts',
    importPath: '@/modules/auth/embed-session/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.external-embed.server',
    sourceRoot: 'apps/wiki/src/modules/auth/external-embed/server',
    entryFile: 'apps/wiki/src/modules/auth/external-embed/server/index.ts',
    importPath: '@/modules/auth/external-embed/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.dpop-consumer.server',
    sourceRoot: 'apps/wiki/src/modules/auth/dpop-consumer/server',
    entryFile: 'apps/wiki/src/modules/auth/dpop-consumer/server/index.ts',
    importPath: '@/modules/auth/dpop-consumer/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.server',
    sourceRoot: 'apps/wiki/src/modules/auth/server',
    entryFile: 'apps/wiki/src/modules/auth/server/index.ts',
    importPath: '@/modules/auth/server',
    runtimeKind: 'server'
  },
  {
    id: 'auth.server.principal',
    sourceRoot: 'apps/wiki/src/modules/auth/server/principal',
    entryFile: 'apps/wiki/src/modules/auth/server/principal/index.ts',
    importPath: '@/modules/auth/server/principal',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.character.query',
    sourceRoot: 'apps/wiki/src/modules/catalog/character/query',
    entryFile: 'apps/wiki/src/modules/catalog/character/query/index.ts',
    importPath: '@/modules/catalog/character/query',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.images.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/images/server',
    entryFile:
      'apps/wiki/src/modules/catalog/images/server/managed-image-origin.ts',
    importPath:
      '@/modules/catalog/images/server/managed-image-origin',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.character.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/character/ui',
    entryFile: 'apps/wiki/src/modules/catalog/character/ui/index.ts',
    importPath: '@/modules/catalog/character/ui',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/character/ui/TextAvatar.tsx',
        importPath: '@/modules/catalog/character/ui/TextAvatar',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.character.contracts',
    sourceRoot: 'apps/wiki/src/modules/catalog/character/contracts',
    entryFile: 'apps/wiki/src/modules/catalog/character/contracts/index.ts',
    importPath: '@/modules/catalog/character/contracts',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.version.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/version',
    entryFile: 'apps/wiki/src/modules/catalog/version/server.ts',
    importPath: '@/modules/catalog/version/server',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.lore.query',
    sourceRoot: 'apps/wiki/src/modules/catalog/lore/query',
    entryFile: 'apps/wiki/src/modules/catalog/lore/query/index.ts',
    importPath: '@/modules/catalog/lore/query',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.lore.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/lore/ui',
    entryFile: 'apps/wiki/src/modules/catalog/lore/ui/LoreSearchNavigation.tsx',
    importPath: '@/modules/catalog/lore/ui/LoreSearchNavigation',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.fortune.routes',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/routes',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/routes/index.ts',
    importPath: '@/modules/catalog/fortune/routes',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.fortune.query',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/query',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/query/index.ts',
    importPath: '@/modules/catalog/fortune/query',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.fortune.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/ui',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/ui/index.ts',
    importPath: '@/modules/catalog/fortune/ui',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.applause.application',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/application',
    entryFile: 'apps/wiki/src/modules/catalog/applause/application/index.ts',
    importPath: '@/modules/catalog/applause/application',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.applause.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/client',
    entryFile: 'apps/wiki/src/modules/catalog/applause/client/ApplauseProvider.tsx',
    importPath: '@/modules/catalog/applause/client/ApplauseProvider',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/ApplauseCoreBoundary.tsx',
        importPath: '@/modules/catalog/applause/client/ApplauseCoreBoundary',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/auth-events.ts',
        importPath: '@/modules/catalog/applause/client/auth-events',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/client-store-contract.ts',
        importPath: '@/modules/catalog/applause/client/client-store-contract',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/client-store.ts',
        importPath: '@/modules/catalog/applause/client/client-store',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/inert-client-store.ts',
        importPath: '@/modules/catalog/applause/client/inert-client-store',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/ui-dependencies.tsx',
        importPath: '@/modules/catalog/applause/client/ui-dependencies',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/display.ts',
        importPath: '@/modules/catalog/applause/client/display',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/feedback-events.ts',
        importPath: '@/modules/catalog/applause/client/feedback-events',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/feedback-presentation.ts',
        importPath: '@/modules/catalog/applause/client/feedback-presentation',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/long-press-events.ts',
        importPath: '@/modules/catalog/applause/client/long-press-events',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/client/quota.ts',
        importPath: '@/modules/catalog/applause/client/quota',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.applause.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/ui',
    entryFile: 'apps/wiki/src/modules/catalog/applause/ui/index.ts',
    importPath: '@/modules/catalog/applause/ui',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/ui/rankings/index.ts',
        importPath: '@/modules/catalog/applause/ui/rankings',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.applause.embed',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/embed',
    entryFile: 'apps/wiki/src/modules/catalog/applause/embed/index.ts',
    importPath: '@/modules/catalog/applause/embed',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.applause.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/server',
    entryFile: 'apps/wiki/src/modules/catalog/applause/server/index.ts',
    importPath: '@/modules/catalog/applause/server',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/applause/server/ranking-cache.ts',
        importPath: '@/modules/catalog/applause/server/ranking-cache',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'catalog.applause.build',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/build',
    entryFile: 'apps/wiki/src/modules/catalog/applause/build/index.ts',
    importPath: '@/modules/catalog/applause/build',
    runtimeKind: 'build'
  },
  {
    id: 'catalog.sharing.domain',
    sourceRoot: 'apps/wiki/src/modules/catalog/sharing/domain',
    entryFile: 'apps/wiki/src/modules/catalog/sharing/domain/index.ts',
    importPath: '@/modules/catalog/sharing/domain',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.sharing.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/sharing/client',
    entryFile: 'apps/wiki/src/modules/catalog/sharing/client/index.ts',
    importPath: '@/modules/catalog/sharing/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/sharing/client/sharing-client-context.tsx',
        importPath: '@/modules/catalog/sharing/client/sharing-client-context',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.sharing.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/sharing/ui',
    entryFile: 'apps/wiki/src/modules/catalog/sharing/ui/index.ts',
    importPath: '@/modules/catalog/sharing/ui',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.sharing.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/sharing/server',
    entryFile: 'apps/wiki/src/modules/catalog/sharing/server/index.ts',
    importPath: '@/modules/catalog/sharing/server',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.sharing.modal-opening',
    sourceRoot: 'apps/wiki/src/modules/catalog/sharing/modal-opening',
    entryFile: 'apps/wiki/src/modules/catalog/sharing/modal-opening/index.ts',
    importPath: '@/modules/catalog/sharing/modal-opening',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.preferences.domain',
    sourceRoot: 'apps/wiki/src/modules/catalog/preferences/domain',
    entryFile: 'apps/wiki/src/modules/catalog/preferences/domain/index.ts',
    importPath: '@/modules/catalog/preferences/domain',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.preferences.migration',
    sourceRoot: 'apps/wiki/src/modules/catalog/preferences/migration',
    entryFile: 'apps/wiki/src/modules/catalog/preferences/migration/index.ts',
    importPath: '@/modules/catalog/preferences/migration',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.preferences.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/preferences/client',
    entryFile: 'apps/wiki/src/modules/catalog/preferences/client/index.ts',
    importPath: '@/modules/catalog/preferences/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/preferences/client/UserPreferencesProvider.tsx',
        importPath: '@/modules/catalog/preferences/client/UserPreferencesProvider',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.preferences.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/preferences/ui',
    entryFile: 'apps/wiki/src/modules/catalog/preferences/ui/RuntimeChrome.tsx',
    importPath: '@/modules/catalog/preferences/ui/RuntimeChrome',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/preferences/ui/CharacterActionButton.tsx',
        importPath: '@/modules/catalog/preferences/ui/CharacterActionButton',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/preferences/ui/DomainMigrationImport.tsx',
        importPath: '@/modules/catalog/preferences/ui/DomainMigrationImport',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/preferences/ui/FavoriteButton.tsx',
        importPath: '@/modules/catalog/preferences/ui/FavoriteButton',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/preferences/ui/ImageSettingsSection.tsx',
        importPath: '@/modules/catalog/preferences/ui/ImageSettingsSection',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.gallery.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/gallery/server',
    entryFile: 'apps/wiki/src/modules/catalog/gallery/server/index.ts',
    importPath: '@/modules/catalog/gallery/server',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.gallery.contracts',
    sourceRoot: 'apps/wiki/src/modules/catalog/gallery/contracts',
    entryFile: 'apps/wiki/src/modules/catalog/gallery/contracts/index.ts',
    importPath: '@/modules/catalog/gallery/contracts',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.gallery.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/gallery/client',
    entryFile: 'apps/wiki/src/modules/catalog/gallery/client/index.ts',
    importPath: '@/modules/catalog/gallery/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/gallery/client/GalleryClient.tsx',
        importPath: '@/modules/catalog/gallery/client/GalleryClient',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/gallery/client/gallery-client-context.tsx',
        importPath: '@/modules/catalog/gallery/client/gallery-client-context',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.gallery.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/gallery/ui',
    entryFile: 'apps/wiki/src/modules/catalog/gallery/ui/index.ts',
    importPath: '@/modules/catalog/gallery/ui',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/gallery/ui/GalleryLoadingState.tsx',
        importPath: '@/modules/catalog/gallery/ui/GalleryLoadingState',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.gallery.modal-opening',
    sourceRoot: 'apps/wiki/src/modules/catalog/gallery/modal-opening',
    entryFile: 'apps/wiki/src/modules/catalog/gallery/modal-opening/index.ts',
    importPath: '@/modules/catalog/gallery/modal-opening',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.character-detail.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/character-detail/server',
    entryFile: 'apps/wiki/src/modules/catalog/character-detail/server/index.ts',
    importPath: '@/modules/catalog/character-detail/server',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.character-detail.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/character-detail/ui',
    entryFile: 'apps/wiki/src/modules/catalog/character-detail/ui/index.ts',
    importPath: '@/modules/catalog/character-detail/ui',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.modal.contracts',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/contracts',
    entryFile: 'apps/wiki/src/modules/catalog/modal/contracts/index.ts',
    importPath: '@/modules/catalog/modal/contracts',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.modal.routes',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/routes',
    entryFile: 'apps/wiki/src/modules/catalog/modal/routes/index.ts',
    importPath: '@/modules/catalog/modal/routes',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.modal.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/client',
    entryFile: 'apps/wiki/src/modules/catalog/modal/client/index.ts',
    importPath: '@/modules/catalog/modal/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/client/ModalInteractionProvider.tsx',
        importPath: '@/modules/catalog/modal/client/ModalInteractionProvider',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/client/RouteModalCoordinator.tsx',
        importPath: '@/modules/catalog/modal/client/RouteModalCoordinator',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/client/ModalBackdrop.tsx',
        importPath: '@/modules/catalog/modal/client/ModalBackdrop',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/client/after-next-paint.ts',
        importPath: '@/modules/catalog/modal/client/after-next-paint',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/client/modal-page-scroll-lock.ts',
        importPath: '@/modules/catalog/modal/client/modal-page-scroll-lock',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.modal.loading',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/loading',
    entryFile: 'apps/wiki/src/modules/catalog/modal/loading/index.ts',
    importPath: '@/modules/catalog/modal/loading',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.modal.embed.routes',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/embed/routes',
    entryFile: 'apps/wiki/src/modules/catalog/modal/embed/routes/index.ts',
    importPath: '@/modules/catalog/modal/embed/routes',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.modal.embed.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/embed/client',
    entryFile: 'apps/wiki/src/modules/catalog/modal/embed/client/index.ts',
    importPath: '@/modules/catalog/modal/embed/client',
    additionalEntries: [
      {
        entryFile:
          'apps/wiki/src/modules/catalog/modal/embed/client/EmbedCloseSurface.tsx',
        importPath:
          '@/modules/catalog/modal/embed/client/EmbedCloseSurface',
      },
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.modal.embed.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/embed/ui',
    entryFile: 'apps/wiki/src/modules/catalog/modal/embed/ui/index.ts',
    importPath: '@/modules/catalog/modal/embed/ui',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.modal.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal/server',
    entryFile: 'apps/wiki/src/modules/catalog/modal/server/index.ts',
    importPath: '@/modules/catalog/modal/server',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/server/asset-route.ts',
        importPath: '@/modules/catalog/modal/server/asset-route',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'catalog.modal.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/modal',
    entryFile: 'apps/wiki/src/modules/catalog/modal/ui/RouteModalCoordinatorProvider.tsx',
    importPath: '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/character/CharacterModalShell.tsx',
        importPath: '@/modules/catalog/modal/character/CharacterModalShell',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/character/ModalCharacterRouteView.tsx',
        importPath: '@/modules/catalog/modal/character/ModalCharacterRouteView',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/lore/LoreModalShell.tsx',
        importPath: '@/modules/catalog/modal/lore/LoreModalShell',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/lore/ModalLoreRouteView.tsx',
        importPath: '@/modules/catalog/modal/lore/ModalLoreRouteView',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/ui/EmbedWikiLink.tsx',
        importPath: '@/modules/catalog/modal/ui/EmbedWikiLink',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/modal/ui/ModalSearchHighlightProvider.tsx',
        importPath: '@/modules/catalog/modal/ui/ModalSearchHighlightProvider',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.changelog.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/changelog/server',
    entryFile: 'apps/wiki/src/modules/catalog/changelog/server/index.ts',
    importPath: '@/modules/catalog/changelog/server',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.changelog.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/changelog/client',
    entryFile: 'apps/wiki/src/modules/catalog/changelog/client/index.ts',
    importPath: '@/modules/catalog/changelog/client',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.changelog.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/changelog/ui',
    entryFile: 'apps/wiki/src/modules/catalog/changelog/ui/index.ts',
    importPath: '@/modules/catalog/changelog/ui',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.changelog.modal-opening',
    sourceRoot: 'apps/wiki/src/modules/catalog/changelog/modal-opening',
    entryFile: 'apps/wiki/src/modules/catalog/changelog/modal-opening/index.ts',
    importPath: '@/modules/catalog/changelog/modal-opening',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.publishing.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/publishing/server',
    entryFile: 'apps/wiki/src/modules/catalog/publishing/server/site-url.ts',
    importPath: '@/modules/catalog/publishing/server/site-url',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/server/agent-markdown.ts',
        importPath: '@/modules/catalog/publishing/server/agent-markdown',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/server/agent-markdown-routes.ts',
        importPath: '@/modules/catalog/publishing/server/agent-markdown-routes',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/server/agent-markdown-paths.ts',
        importPath: '@/modules/catalog/publishing/server/agent-markdown-paths',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/server/og-assets.ts',
        importPath: '@/modules/catalog/publishing/server/og-assets',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/server/og-render.tsx',
        importPath: '@/modules/catalog/publishing/server/og-render',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'catalog.publishing.metadata',
    sourceRoot: 'apps/wiki/src/modules/catalog/publishing/metadata.ts',
    entryFile: 'apps/wiki/src/modules/catalog/publishing/metadata.ts',
    importPath: '@/modules/catalog/publishing/metadata',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.publishing.config',
    sourceRoot: 'apps/wiki/src/modules/catalog/publishing/config',
    entryFile: 'apps/wiki/src/modules/catalog/publishing/config/agent-friendly.mjs',
    importPath: '#publishing/agent-friendly',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/publishing/config/public-discovery-cache.mjs',
        importPath: '#publishing/public-discovery-cache',
      },
    ],
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.terms.ui',
    sourceRoot: 'apps/wiki/src/modules/catalog/terms/ui',
    entryFile: 'apps/wiki/src/modules/catalog/terms/ui/index.ts',
    importPath: '@/modules/catalog/terms/ui',
    runtimeKind: 'client'
  },
  {
    id: 'platform.analytics',
    sourceRoot: 'apps/wiki/src/platform/analytics',
    entryFile: 'apps/wiki/src/platform/analytics/config.ts',
    importPath: '@/platform/analytics/config',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.assets',
    sourceRoot: 'apps/wiki/src/platform/assets',
    entryFile: 'apps/wiki/src/platform/assets/config.ts',
    importPath: '@/platform/assets/config',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.fonts',
    sourceRoot: 'apps/wiki/src/platform/fonts',
    entryFile: 'apps/wiki/src/platform/fonts/config.ts',
    importPath: '@/platform/fonts/config',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.image',
    sourceRoot: 'apps/wiki/src/platform/image',
    entryFile: 'apps/wiki/src/platform/image/index.ts',
    importPath: '@/platform/image',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'platform.image.client',
    sourceRoot: 'apps/wiki/src/platform/image/client',
    entryFile: 'apps/wiki/src/platform/image/client/index.ts',
    importPath: '@/platform/image/client',
    runtimeKind: 'client'
  },
  {
    id: 'platform.providers.server',
    sourceRoot: 'apps/wiki/src/platform/providers',
    entryFile: 'apps/wiki/src/platform/providers/index.ts',
    importPath: '@/platform/providers/server',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/assets.ts',
        importPath: '#wiki/provider/assets',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/cache-headers.ts',
        importPath: '#wiki/provider/cache-headers',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/catalog-search.ts',
        importPath: '#wiki/provider/catalog-search',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/character-registry-asset.ts',
        importPath: '#wiki/provider/character-registry-asset',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/fonts.ts',
        importPath: '#wiki/provider/fonts',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/image-optimization.ts',
        importPath: '#wiki/provider/image-optimization',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/modal-route-boundary.ts',
        importPath: '#wiki/provider/modal-route-boundary',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/ranking-cache.ts',
        importPath: '#wiki/provider/ranking-cache',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/request-identity.ts',
        importPath: '#wiki/provider/request-identity',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/static-asset-boundary.ts',
        importPath: '#wiki/provider/static-asset-boundary',
      },
      {
        entryFile: 'apps/wiki/src/platform/providers/cloudflare/zone-proxy.ts',
        importPath: '#wiki/provider/zone-proxy',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'platform.providers.client',
    sourceRoot: 'apps/wiki/src/platform/providers/client',
    entryFile: 'apps/wiki/src/platform/providers/client/cloudflare/image.tsx',
    importPath: '#wiki/provider/image',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.client-data.domain',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/domain',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/domain/index.ts',
    importPath: '@/modules/catalog/client-data/domain',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.client-data.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/client',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/client/index.ts',
    importPath: '@/modules/catalog/client-data/client',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/client-data/client/provider.tsx',
        importPath: '@/modules/catalog/client-data/client/provider',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.client-data.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/client-data/server',
    entryFile: 'apps/wiki/src/modules/catalog/client-data/server/index.ts',
    importPath: '@/modules/catalog/client-data/server',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/client-data/server/build/modal-assets.ts',
        importPath: '@/modules/catalog/client-data/server/build/modal-assets',
      },
      {
        entryFile: 'apps/wiki/src/modules/catalog/client-data/server/modal-assets-manifest.ts',
        importPath: '@/modules/catalog/client-data/server/modal-assets-manifest',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'catalog.agent-knowledge.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/agent-knowledge/client',
    entryFile:
      'apps/wiki/src/modules/catalog/agent-knowledge/client/WikiAgentKnowledgeWebMcp.tsx',
    importPath:
      '@/modules/catalog/agent-knowledge/client/WikiAgentKnowledgeWebMcp',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.agent-knowledge.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/agent-knowledge/server',
    entryFile: 'apps/wiki/src/modules/catalog/agent-knowledge/server/http.ts',
    importPath: '@/modules/catalog/agent-knowledge/server/http',
    runtimeKind: 'server'
  },
  {
    id: 'catalog.search.core',
    sourceRoot: 'apps/wiki/src/modules/catalog/search/core',
    entryFile: 'apps/wiki/src/modules/catalog/search/core/provider.ts',
    importPath: '@/modules/catalog/search/core/provider',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/search/core/ranking.ts',
        importPath: '@/modules/catalog/search/core/ranking',
      }
    ],
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.search.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/search/client',
    entryFile: 'apps/wiki/src/modules/catalog/search/client/provider.ts',
    importPath: '@/modules/catalog/search/client/provider',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/search/client/use-catalog-search.ts',
        importPath: '@/modules/catalog/search/client/use-catalog-search',
      }
    ],
    runtimeKind: 'client'
  },
  {
    id: 'catalog.search.server',
    sourceRoot: 'apps/wiki/src/modules/catalog/search/server',
    entryFile: 'apps/wiki/src/modules/catalog/search/server/index.ts',
    importPath: '@/modules/catalog/search/server',
    additionalEntries: [
      {
        entryFile: 'apps/wiki/src/modules/catalog/search/server/provider.ts',
        importPath: '@/modules/catalog/search/server/provider',
      }
    ],
    runtimeKind: 'server'
  },
  {
    id: 'catalog.lore.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/lore/client',
    entryFile: 'apps/wiki/src/modules/catalog/lore/client/index.ts',
    importPath: '@/modules/catalog/lore/client',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.fortune.client',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/client',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/client/index.ts',
    importPath: '@/modules/catalog/fortune/client',
    runtimeKind: 'client'
  },
  {
    id: 'catalog.fortune.contracts',
    sourceRoot: 'apps/wiki/src/modules/catalog/fortune/contracts',
    entryFile: 'apps/wiki/src/modules/catalog/fortune/contracts/index.ts',
    importPath: '@/modules/catalog/fortune/contracts',
    runtimeKind: 'browser-safe'
  },
  {
    id: 'scripts.workshop.tavern',
    sourceRoot: 'apps/scripts/src/modules/workshop/tavern',
    entryFile: 'apps/scripts/src/modules/workshop/tavern/index.ts',
    importPath: '@/modules/workshop/tavern',
    additionalEntries: [
      { entryFile: 'apps/scripts/src/modules/workshop/tavern/shared/persistence-http.ts', importPath: '@/modules/workshop/tavern/shared/persistence-http' },
      {
        entryFile: 'apps/scripts/src/modules/workshop/tavern/entrypoint/index.ts',
        importPath: '@/modules/workshop/tavern/entrypoint',
      },
      {
        entryFile: 'apps/scripts/src/modules/workshop/tavern/runtime/index.ts',
        importPath: '@/modules/workshop/tavern/runtime',
      },
      {
        entryFile: 'apps/scripts/src/modules/workshop/tavern/runtime/entry-index-state.ts',
        importPath: '@/modules/workshop/tavern/runtime/entry-index-state',
      }
    ],
    runtimeKind: 'widget'
  }
];

const {
  catalog: catalogPackageEntries,
  'catalog-data': catalogDataEntries,
  ui: uiEntries,
  schema: schemaEntries,
  i18n: i18nEntries,
  'rule-engine': ruleEngineEntries,
  search: searchEntries,
  webmcp: webmcpEntries,
  notifications: notificationEntries,
  auth: sharedAuthEntries,
  monitoring: monitoringPackageEntries,
  'cloudflare-waf': cloudflareWafEntries,
  cli: cliEntries,
} = derivePackageEntries();

const notificationAppEntries: PublicEntryDefinition[] = [
  {
    id: 'wiki.notifications.server',
    sourceRoot: 'apps/wiki/src/modules/notifications/server',
    entryFile: 'apps/wiki/src/modules/notifications/server/consumer.ts',
    importPath: '@/modules/notifications/server/consumer',
    additionalEntries: [{
      entryFile: 'apps/wiki/src/modules/notifications/server/security.ts',
      importPath: '@/modules/notifications/server/security',
    }, {
      entryFile: 'apps/wiki/src/modules/notifications/server/rules.ts',
      importPath: '@/modules/notifications/server/rules',
    }, {
      entryFile: 'apps/wiki/src/modules/notifications/server/diagnostics.ts',
      importPath: '@/modules/notifications/server/diagnostics',
    }],
    runtimeKind: 'server',
  },
  {
    id: 'wiki.notifications.contracts',
    sourceRoot: 'apps/wiki/src/modules/notifications/server/contracts.ts',
    entryFile: 'apps/wiki/src/modules/notifications/server/contracts.ts',
    importPath: '@/modules/notifications/server/contracts',
    runtimeKind: 'server',
  },
  {
    id: 'wiki.notifications.provider',
    sourceRoot: 'apps/wiki/src/platform/providers/cloudflare/notifications.ts',
    entryFile: 'apps/wiki/src/platform/providers/cloudflare/notifications.ts',
    importPath: '#wiki/provider/notifications',
    runtimeKind: 'server',
  },
  {
    id: 'wiki.notifications.actors',
    sourceRoot: 'apps/wiki/src/platform/providers/cloudflare/notifications',
    entryFile: 'apps/wiki/src/platform/providers/cloudflare/notifications/actors.ts',
    importPath: '@/platform/providers/cloudflare/notifications/actors',
    additionalEntries: [{
      entryFile: 'apps/wiki/src/platform/providers/cloudflare/notifications/socket.ts',
      importPath: '@/platform/providers/cloudflare/notifications/socket',
    }],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.notifications.server',
    sourceRoot: 'apps/workshop/src/modules/notifications/server',
    entryFile: 'apps/workshop/src/modules/notifications/server/handlers.ts',
    importPath: '@/modules/notifications/server/handlers',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.notifications.ui',
    sourceRoot: 'apps/workshop/src/modules/notifications/ui',
    entryFile: 'apps/workshop/src/modules/notifications/ui/administration-page.tsx',
    importPath: '@/modules/notifications/ui/administration-page',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.notifications.provider',
    sourceRoot: 'apps/workshop/src/platform/providers/cloudflare/notifications.ts',
    entryFile: 'apps/workshop/src/platform/providers/cloudflare/notifications.ts',
    importPath: '#workshop/provider/notifications',
    runtimeKind: 'server',
  },
];

const scriptsPackageEntries: PublicEntryDefinition[] = [
  {
    id: 'scripts.character-creator',
    sourceRoot: 'apps/scripts/src/modules/character-creator',
    entryFile: 'apps/scripts/src/modules/character-creator/main.ts',
    importPath: '@/modules/character-creator/main',
    runtimeKind: 'widget',
  },
  {
    id: 'platform.embedded',
    sourceRoot: 'apps/scripts/src/platform/embedded',
    entryFile: 'apps/scripts/src/platform/embedded/index.ts',
    importPath: '@/platform/embedded',
    additionalEntries: [
      {
        entryFile: 'apps/scripts/src/platform/embedded/loader.ts',
        importPath: '@/platform/embedded/loader',
      }
    ],
    runtimeKind: 'browser-safe'
  },
  {
    id: 'catalog.terms.widget',
    sourceRoot: 'apps/scripts/src/modules/catalog/terms/widget',
    entryFile: 'apps/scripts/src/modules/catalog/terms/widget/index.ts',
    importPath: '@/modules/catalog/terms/widget',
    runtimeKind: 'widget'
  },
  {
    id: 'catalog.applause.widget',
    sourceRoot: 'apps/scripts/src/modules/catalog/applause/widget',
    entryFile: 'apps/scripts/src/modules/catalog/applause/widget/index.ts',
    importPath: '@/modules/catalog/applause/widget',
    runtimeKind: 'widget'
  },
  {
    id: 'platform.embed',
    sourceRoot: 'apps/scripts/src/platform/embed',
    entryFile: 'apps/scripts/src/platform/embed/index.ts',
    importPath: '@/platform/embed',
    additionalEntries: [{
      entryFile: 'apps/scripts/src/platform/embed/host-theme.ts',
      importPath: '@/platform/embed/host-theme',
    }, {
      entryFile: 'apps/scripts/src/platform/embed/locale.ts',
      importPath: '@/platform/embed/locale',
    }],
    runtimeKind: 'browser-safe'
  }
];





const monitoringEntries: PublicEntryDefinition[] = [
  ...monitoringPackageEntries,
  ...cloudflareWafEntries,
  ...cliEntries,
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
]



const workshopEntries: PublicEntryDefinition[] = [
  {
    id: 'workshop.registry.action-slots',
    sourceRoot: 'apps/workshop/src/modules/registry/ui/ConsumerRegistryActionSlots.ts',
    entryFile: 'apps/workshop/src/modules/registry/ui/ConsumerRegistryActionSlots.ts',
    importPath: '@/modules/registry/ui/ConsumerRegistryActionSlots',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.shell.application-messages',
    sourceRoot: 'apps/workshop/src/modules/shell/application-messages.ts',
    entryFile: 'apps/workshop/src/modules/shell/application-messages.ts',
    importPath: '@/modules/shell/application-messages',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.messages',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/messages.ts',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/messages.ts',
    importPath: '@/modules/local-preview/ui/messages',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.explorer-messages',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/components/explorer-messages.ts',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/components/explorer-messages.ts',
    importPath: '@/modules/local-preview/ui/components/explorer-messages',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.graph-messages',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/components/graph-messages.ts',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/components/graph-messages.ts',
    importPath: '@/modules/local-preview/ui/components/graph-messages',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.local-preview.workspace-messages',
    sourceRoot: 'apps/workshop/src/modules/local-preview/ui/components/workspace-messages.ts',
    entryFile: 'apps/workshop/src/modules/local-preview/ui/components/workspace-messages.ts',
    importPath: '@/modules/local-preview/ui/components/workspace-messages',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.registry.messages',
    sourceRoot: 'apps/workshop/src/modules/registry/ui/messages.ts',
    entryFile: 'apps/workshop/src/modules/registry/ui/messages.ts',
    importPath: '@/modules/registry/ui/messages',
    runtimeKind: 'browser-safe',
  },

  {
    id: 'workshop.local-preview.resolver-wasm',
    sourceRoot: 'apps/workshop/generated/resolver',
    entryFile: 'apps/workshop/generated/resolver/workshop_resolver.js',
    importPath: '#resolver-wasm',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/generated/resolver/workshop_resolver_url.ts',
        importPath: '#resolver-wasm-url',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.access.server',
    sourceRoot: 'apps/workshop/src/modules/access/server',
    entryFile: 'apps/workshop/src/modules/access/server/index.ts',
    importPath: '@/modules/access/server',
    additionalEntries: [
      { entryFile: 'apps/workshop/src/modules/access/server/policy.ts', importPath: '@/modules/access/server/policy' },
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/assets/domain/contracts.ts',
        importPath: '@/modules/assets/domain/contracts',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.assets.server',
    sourceRoot: 'apps/workshop/src/modules/assets/server',
    entryFile:
      'apps/workshop/src/modules/assets/server/attachment-operations.ts',
    importPath: '@/modules/assets/server/attachment-operations',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/drizzle-attachment-persistence.ts',
        importPath:
          '@/modules/assets/server/drizzle-attachment-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/drizzle-maintenance-persistence.ts',
        importPath:
          '@/modules/assets/server/drizzle-maintenance-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/drizzle-normalization-persistence.ts',
        importPath:
          '@/modules/assets/server/drizzle-normalization-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/drizzle-persistence-primitives.ts',
        importPath:
          '@/modules/assets/server/drizzle-persistence-primitives',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/persistence.ts',
        importPath:
          '@/modules/assets/server/persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/drizzle-upload-persistence.ts',
        importPath:
          '@/modules/assets/server/drizzle-upload-persistence',
      },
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
          'apps/workshop/src/modules/assets/server/maintenance-operations.ts',
        importPath: '@/modules/assets/server/maintenance-operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/normalization-operations.ts',
        importPath: '@/modules/assets/server/normalization-operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/preview-operations.ts',
        importPath: '@/modules/assets/server/preview-operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/private-image-gc-transition.ts',
        importPath:
          '@/modules/assets/server/private-image-gc-transition',
      },
      {
        entryFile:
          'apps/workshop/src/modules/assets/server/upload-operations.ts',
        importPath: '@/modules/assets/server/upload-operations',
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
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/blank-draft.ts',
        importPath: '@/modules/authoring/domain/blank-draft',
      },
      {
        entryFile: 'apps/workshop/src/modules/authoring/domain/quick-character-contracts.ts',
        importPath: '@/modules/authoring/domain/quick-character-contracts',
      },
      {
        entryFile: 'apps/workshop/src/modules/authoring/domain/quick-character.ts',
        importPath: '@/modules/authoring/domain/quick-character',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/section-mutations.ts',
        importPath: '@/modules/authoring/domain/section-mutations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/section-size.ts',
        importPath: '@/modules/authoring/domain/section-size',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/domain/tavern-json-import.ts',
        importPath: '@/modules/authoring/domain/tavern-json-import',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.authoring.server',
    sourceRoot: 'apps/workshop/src/modules/authoring/server',
    entryFile:
      'apps/workshop/src/modules/authoring/server/dashboard-query.ts',
    importPath: '@/modules/authoring/server/dashboard-query',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/draft-diff.ts',
        importPath: '@/modules/authoring/server/draft-diff',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/draft-diff-runtime.ts',
        importPath: '@/modules/authoring/server/draft-diff-runtime',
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
          'apps/workshop/src/modules/authoring/server/drizzle-image-preview-persistence.ts',
        importPath:
          '@/modules/authoring/server/drizzle-image-preview-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/editor-query.ts',
        importPath: '@/modules/authoring/server/editor-query',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/package-create.ts',
        importPath: '@/modules/authoring/server/package-create',
      },
      {
        entryFile: 'apps/workshop/src/modules/authoring/server/quick-character-create.ts',
        importPath: '@/modules/authoring/server/quick-character-create',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/read-model.ts',
        importPath: '@/modules/authoring/server/read-model',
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
        entryFile: 'apps/workshop/src/modules/authoring/server/runtime.ts',
        importPath: '@/modules/authoring/server/runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/resolution-preview-runtime.ts',
        importPath: '@/modules/authoring/server/resolution-preview-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/section-mutations.ts',
        importPath: '@/modules/authoring/server/section-mutations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/server/section-read-query.ts',
        importPath: '@/modules/authoring/server/section-read-query',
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
      { entryFile: 'apps/workshop/src/modules/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace.tsx', importPath: '@/modules/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace' },
      { entryFile: 'apps/workshop/src/modules/authoring/ui/editor/opening-presets/opening-presets.css', importPath: '@/modules/authoring/ui/editor/opening-presets/opening-presets.css' },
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
        entryFile: 'apps/workshop/src/modules/authoring/ui/editor/QuickCharacterWorkspace.tsx',
        importPath: '@/modules/authoring/ui/editor/QuickCharacterWorkspace',
      },
      {
        entryFile: 'apps/workshop/src/modules/authoring/ui/create/CharacterCreateForm.tsx',
        importPath: '@/modules/authoring/ui/create/CharacterCreateForm',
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
    id: 'workshop.content.domain',
    sourceRoot: 'apps/workshop/src/modules/content/domain',
    entryFile: 'apps/workshop/src/modules/content/domain/index.ts',
    importPath: '@/modules/content/domain',
    additionalEntries: [
      { entryFile: 'apps/workshop/src/modules/content/domain/opening-preset-fields.ts', importPath: '@/modules/content/domain/opening-preset-fields' },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/draft.ts',
        importPath: '@/modules/content/domain/draft',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/draft-entry-identity.ts',
        importPath:
          '@/modules/content/domain/draft-entry-identity',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/draft-slices.ts',
        importPath: '@/modules/content/domain/draft-slices',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/entry-rules.ts',
        importPath: '@/modules/content/domain/entry-rules',
      },
      {
        entryFile: 'apps/workshop/src/modules/content/domain/character-name.ts',
        importPath: '@/modules/content/domain/character-name',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/manifest.ts',
        importPath: '@/modules/content/domain/manifest',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/package-tags.ts',
        importPath: '@/modules/content/domain/package-tags',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/primitives.ts',
        importPath: '@/modules/content/domain/primitives',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/domain/validation.ts',
        importPath: '@/modules/content/domain/validation',
      },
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
          'apps/workshop/src/modules/content/server/draft-slice-storage.ts',
        importPath: '@/modules/content/server/draft-slice-storage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/server/draft-read-projection.ts',
        importPath: '@/modules/content/server/draft-read-projection',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/server/draft-storage.ts',
        importPath: '@/modules/content/server/draft-storage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/server/drizzle-draft-slices.ts',
        importPath: '@/modules/content/server/drizzle-draft-slices',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/server/resource-references/contracts.ts',
        importPath:
          '@/modules/content/server/resource-references/contracts',
      },
      {
        entryFile:
          'apps/workshop/src/modules/content/server/resource-references/draft.ts',
        importPath:
          '@/modules/content/server/resource-references/draft',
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/content-diff/server/drizzle-baseline.ts',
        importPath: '@/modules/content-diff/server/drizzle-baseline',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.cleanup.domain',
    sourceRoot: 'apps/workshop/src/modules/cleanup/domain',
    entryFile: 'apps/workshop/src/modules/cleanup/domain/index.ts',
    importPath: '@/modules/cleanup/domain',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.cleanup.server',
    sourceRoot: 'apps/workshop/src/modules/cleanup/server',
    entryFile: 'apps/workshop/src/modules/cleanup/server/index.ts',
    importPath: '@/modules/cleanup/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/cleanup/server/outbox.ts',
        importPath: '@/modules/cleanup/server/outbox',
      },
      {
        entryFile:
          'apps/workshop/src/modules/cleanup/server/publisher.ts',
        importPath: '@/modules/cleanup/server/publisher',
      },
      {
        entryFile:
          'apps/workshop/src/modules/cleanup/server/reconciliation.ts',
        importPath: '@/modules/cleanup/server/reconciliation',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.dymod.domain',
    sourceRoot: 'apps/workshop/src/modules/dymod/domain',
    entryFile: 'apps/workshop/src/modules/dymod/domain/index.ts',
    importPath: '@/modules/dymod/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/dymod/domain/artifact-media.ts',
        importPath: '@/modules/dymod/domain/artifact-media',
      },
      {
        entryFile: 'apps/workshop/src/modules/dymod/domain/key-registry.ts',
        importPath: '@/modules/dymod/domain/key-registry',
      },
    ],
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/identity/domain/authorization.ts',
        importPath: '@/modules/identity/domain/authorization',
      },
      {
        entryFile:
          'apps/workshop/src/modules/identity/domain/contracts.ts',
        importPath: '@/modules/identity/domain/contracts',
      },
    ],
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
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/http-access-error.ts',
        importPath: '@/modules/administration/server/http-access-error',
      },
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/drizzle-cleanup-administration.ts',
        importPath:
          '@/modules/administration/server/drizzle-cleanup-administration',
      },
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/cleanup-request-service.ts',
        importPath:
          '@/modules/administration/server/cleanup-request-service',
      },
      {
        entryFile:
          'apps/workshop/src/modules/administration/server/cleanup-runtime.ts',
        importPath: '@/modules/administration/server/cleanup-runtime',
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
    additionalEntries: [
      {
        entryFile: 'apps/workshop/src/modules/administration/ui/admin-page.tsx',
        importPath: '@/modules/administration/ui/admin-page',
      },
      {
        entryFile: 'apps/workshop/src/modules/administration/ui/administration.css',
        importPath: '@/modules/administration/ui/administration.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/administration/ui/administration-navigation.tsx',
        importPath:
          '@/modules/administration/ui/administration-navigation',
      },
    ],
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
        entryFile:
          'apps/workshop/src/modules/identity/server/read-only-request-identity.ts',
        importPath:
          '@/modules/identity/server/read-only-request-identity',
      },
      {
        entryFile: 'apps/workshop/src/modules/identity/server/read-only-identity.ts',
        importPath: '@/modules/identity/server/read-only-identity',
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/actual-state.ts',
        importPath: '@/modules/local-preview/domain/actual-state',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/card-manifest-binding.ts',
        importPath: '@/modules/local-preview/domain/card-manifest-binding',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/card-entry-name.ts',
        importPath: '@/modules/local-preview/domain/card-entry-name',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/domain/errors.ts',
        importPath: '@/modules/local-preview/domain/errors',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/installed-package-recognition.ts',
        importPath:
          '@/modules/local-preview/domain/installed-package-recognition',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/local-snapshot.ts',
        importPath: '@/modules/local-preview/domain/local-snapshot',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/domain/limits.ts',
        importPath: '@/modules/local-preview/domain/limits',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/domain/bounded-json.ts',
        importPath: '@/modules/local-preview/domain/bounded-json',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/package-release-content.ts',
        importPath: '@/modules/local-preview/domain/package-release-content',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/pinned-registry.ts',
        importPath: '@/modules/local-preview/domain/pinned-registry',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/domain/proposal.ts',
        importPath: '@/modules/local-preview/domain/proposal',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/release-document-closure.ts',
        importPath:
          '@/modules/local-preview/domain/release-document-closure',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/resolver/adapter.ts',
        importPath: '@/modules/local-preview/domain/resolver/adapter',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/resolver/kernel.ts',
        importPath: '@/modules/local-preview/domain/resolver/kernel',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/resolver/wire.ts',
        importPath: '@/modules/local-preview/domain/resolver/wire',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/domain/tavern-local-snapshot.ts',
        importPath: '@/modules/local-preview/domain/tavern-local-snapshot',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/domain/verdict.ts',
        importPath: '@/modules/local-preview/domain/verdict',
      },
    ],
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
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/worker/workshop-preview.worker.ts',
        importPath:
          '@/modules/local-preview/worker/workshop-preview.worker',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/worker/resolver.worker.ts',
        importPath:
          '@/modules/local-preview/worker/resolver.worker',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/worker/direct-wasm-resolver-kernel.ts',
        importPath:
          '@/modules/local-preview/worker/direct-wasm-resolver-kernel',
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
          'apps/workshop/src/modules/local-preview/client/settle-before-abort.ts',
        importPath:
          '@/modules/local-preview/client/settle-before-abort',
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
          'apps/workshop/src/modules/local-preview/client/tavern-diagnostics.ts',
        importPath:
          '@/modules/local-preview/client/tavern-diagnostics',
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
    sourceRoot: 'apps/workshop/src/modules/local-preview/view-model',
    entryFile: 'apps/workshop/src/modules/local-preview/view-model/index.ts',
    importPath: '@/modules/local-preview/view-model',
    additionalEntries: [{
      entryFile:
        'apps/workshop/src/modules/local-preview/view-model/empty-projection.ts',
      importPath:
        '@/modules/local-preview/view-model/empty-projection',
    }, {
      entryFile:
        'apps/workshop/src/modules/local-preview/view-model/package-update.ts',
      importPath:
        '@/modules/local-preview/view-model/package-update',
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
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewDiagnosticOverlay.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewDiagnosticOverlay',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewGraph.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewGraph',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector',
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
        entryFile: 'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewFailureNotices.tsx',
        importPath: '@/modules/local-preview/ui/session/WorkshopPreviewFailureNotices',
      },
      {
        entryFile: 'apps/workshop/src/modules/local-preview/ui/session/workshop-preview-failure-messages.ts',
        importPath: '@/modules/local-preview/ui/session/workshop-preview-failure-messages',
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
          'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewConsumerNotFoundRecovery.tsx',
        importPath:
          '@/modules/local-preview/ui/session/WorkshopPreviewConsumerNotFoundRecovery',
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
          'apps/workshop/src/modules/local-preview/ui/panel/WorkshopPreviewPanelContent.tsx',
        importPath:
          '@/modules/local-preview/ui/panel/WorkshopPreviewPanelContent',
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
          'apps/workshop/src/modules/moderation/server/package-governance.ts',
        importPath: '@/modules/moderation/server/package-governance',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/package-moderation.ts',
        importPath: '@/modules/moderation/server/package-moderation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/release-governance.ts',
        importPath: '@/modules/moderation/server/release-governance',
      },
      {
        entryFile:
          'apps/workshop/src/modules/moderation/server/release-moderation.ts',
        importPath: '@/modules/moderation/server/release-moderation',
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
          'apps/workshop/src/modules/publication/domain/attempt.ts',
        importPath:
          '@/modules/publication/domain/attempt',
      },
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
          'apps/workshop/src/modules/publication/domain/shared.ts',
        importPath: '@/modules/publication/domain/shared',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/domain/visible-state.ts',
        importPath: '@/modules/publication/domain/visible-state',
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
          'apps/workshop/src/modules/publication/server/expired-workflow-recovery.ts',
        importPath: '@/modules/publication/server/expired-workflow-recovery',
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
          'apps/workshop/src/modules/publication/server/release-asset-identity.ts',
        importPath:
          '@/modules/publication/server/release-asset-identity',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/retry-availability.ts',
        importPath:
          '@/modules/publication/server/retry-availability',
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
          'apps/workshop/src/modules/publication/server/manual-retry.ts',
        importPath: '@/modules/publication/server/manual-retry',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/server/workflow-start.ts',
        importPath: '@/modules/publication/server/workflow-start',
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
          'apps/workshop/src/modules/publication/workflow/operations.ts',
        importPath: '@/modules/publication/workflow/operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/orchestration.ts',
        importPath: '@/modules/publication/workflow/orchestration',
      },
      {
        entryFile:
          'apps/workshop/src/modules/publication/workflow/terminal-error.ts',
        importPath: '@/modules/publication/workflow/terminal-error',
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
      { entryFile: 'apps/workshop/src/modules/registry/domain/public-cache-policy.ts', importPath: '@/modules/registry/domain/public-cache-policy' },
      { entryFile: 'apps/workshop/src/modules/registry/domain/opening-directory.ts', importPath: '@/modules/registry/domain/opening-directory' },
      { entryFile: 'apps/workshop/src/modules/registry/domain/opening-directory-projection.ts', importPath: '@/modules/registry/domain/opening-directory-projection' },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/errors.ts',
        importPath: '@/modules/registry/domain/errors',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/metadata-queue-message.ts',
        importPath: '@/modules/registry/domain/metadata-queue-message',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/release-document.ts',
        importPath: '@/modules/registry/domain/release-document',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-common.ts',
        importPath: '@/modules/registry/domain/snapshot-common',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-codec.ts',
        importPath: '@/modules/registry/domain/snapshot-codec',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-descriptor.ts',
        importPath: '@/modules/registry/domain/snapshot-descriptor',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-index.ts',
        importPath: '@/modules/registry/domain/snapshot-index',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/snapshot-publication.ts',
        importPath: '@/modules/registry/domain/snapshot-publication',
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
        entryFile:
          'apps/workshop/src/modules/registry/domain/directory-sort.ts',
        importPath: '@/modules/registry/domain/directory-sort',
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
        entryFile:
          'apps/workshop/src/modules/registry/domain/modal-entry-presentation.ts',
        importPath:
          '@/modules/registry/domain/modal-entry-presentation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/domain/readme-preview.ts',
        importPath: '@/modules/registry/domain/readme-preview',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/routes.ts',
        importPath: '@/modules/registry/domain/routes',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/domain/preview-route.ts',
        importPath: '@/modules/registry/domain/preview-route',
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
      { entryFile: 'apps/workshop/src/modules/registry/server/publication/signer.ts', importPath: '@/modules/registry/server/publication/signer' },
      { entryFile: 'apps/workshop/src/modules/registry/server/materialized-opening-directory.ts', importPath: '@/modules/registry/server/materialized-opening-directory' },
      { entryFile: 'apps/workshop/src/modules/registry/server/materialized-registry-reader.ts', importPath: '@/modules/registry/server/materialized-registry-reader' },
      { entryFile: 'apps/workshop/src/modules/registry/server/materialized-artifact.ts', importPath: '@/modules/registry/server/materialized-artifact' },
      { entryFile: 'apps/workshop/src/modules/registry/server/artifact-download-service.ts', importPath: '@/modules/registry/server/artifact-download-service' },
      { entryFile: 'apps/workshop/src/modules/registry/server/opening-directory-http.ts', importPath: '@/modules/registry/server/opening-directory-http' },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/card-catalog.ts',
        importPath: '@/modules/registry/server/card-catalog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/consumer-cache.ts',
        importPath:
          '@/modules/registry/server/consumer-cache',
      },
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
          'apps/workshop/src/modules/registry/server/metadata-queue-publisher.ts',
        importPath:
          '@/modules/registry/server/metadata-queue-publisher',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/modal-entry.ts',
        importPath:
          '@/modules/registry/server/modal-entry',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/artifact-consumer-runtime.ts',
        importPath: '@/modules/registry/server/artifact-consumer-runtime',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/artifact-consumer-auth.ts',
        importPath: '@/modules/registry/server/artifact-consumer-auth',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/artifact-consumer-dpop.ts',
        importPath: '@/modules/registry/server/artifact-consumer-dpop',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/consumer-preview-access.ts',
        importPath: '@/modules/registry/server/consumer-preview-access',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/materialized-release-document.ts',
        importPath: '@/modules/registry/server/materialized-release-document',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/entry-preview-http.ts',
        importPath: '@/modules/registry/server/entry-preview-http',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/server/public-cache-policy.ts',
        importPath: '@/modules/registry/server/public-cache-policy',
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
          'apps/workshop/src/modules/registry/server/publication/metadata-queue.ts',
        importPath:
          '@/modules/registry/server/publication/metadata-queue',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/publication/runtime.ts',
        importPath:
          '@/modules/registry/server/publication/runtime',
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
      { entryFile: 'apps/workshop/src/modules/registry/ui/OpeningPresetValues.tsx', importPath: '@/modules/registry/ui/OpeningPresetValues' },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/registry.css',
        importPath: '@/modules/registry/ui/registry.css',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/workshop-modal.css',
        importPath: '@/modules/registry/ui/workshop-modal.css',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/DirectoryFilters.tsx',
        importPath: '@/modules/registry/ui/DirectoryFilters',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/PackageTags.tsx',
        importPath: '@/modules/registry/ui/PackageTags',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PackageDownloadCount.tsx',
        importPath: '@/modules/registry/ui/PackageDownloadCount',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/PackageTypeBadge.tsx',
        importPath: '@/modules/registry/ui/PackageTypeBadge',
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
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/SafeMarkdown.tsx',
        importPath: '@/modules/registry/ui/SafeMarkdown',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/template-markdown.tsx',
        importPath: '@/modules/registry/ui/template-markdown',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.registry.ui.client',
    sourceRoot: 'apps/workshop/src/modules/registry/ui/client',
    entryFile: 'apps/workshop/src/modules/registry/ui/client/index.ts',
    importPath: '@/modules/registry/ui/client',
    additionalEntries: [
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/client/VirtualizedPackageMasonry.tsx',
        importPath: '@/modules/registry/ui/client/VirtualizedPackageMasonry',
      },
      { entryFile: 'apps/workshop/src/modules/registry/ui/client/OpeningDirectoryBridge.tsx', importPath: '@/modules/registry/ui/client/OpeningDirectoryBridge' },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerDirectoryPage.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerDirectoryPage',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerPackageDirectory.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerPackageDirectory',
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
          'apps/workshop/src/modules/registry/ui/client/registry-failure-presentation.ts',
        importPath:
          '@/modules/registry/ui/client/registry-failure-presentation',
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
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/use-directory-query-state.ts',
        importPath:
          '@/modules/registry/ui/client/use-directory-query-state',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/WorkshopEmbedStatus.tsx',
        importPath:
          '@/modules/registry/ui/client/WorkshopEmbedStatus',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerReleaseEntryButton.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerReleaseEntryButton',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ReleaseImageGallery.tsx',
        importPath:
          '@/modules/registry/ui/client/ReleaseImageGallery',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerReleaseTextFragment.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerReleaseTextFragment',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/ConsumerReleaseInventoryPager.tsx',
        importPath:
          '@/modules/registry/ui/client/ConsumerReleaseInventoryPager',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/workshop-modal-images.tsx',
        importPath:
          '@/modules/registry/ui/client/workshop-modal-images',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/WorkshopModalContent.tsx',
        importPath:
          '@/modules/registry/ui/client/WorkshopModalContent',
      },
      {
        entryFile: 'apps/workshop/src/modules/registry/ui/client/WorkshopConsumerPreview.tsx',
        importPath: '@/modules/registry/ui/client/WorkshopConsumerPreview',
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/session/WorkshopConsumerRegistryContext.ts',
        importPath:
          '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider.tsx',
        importPath:
          '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.resolution.domain',
    sourceRoot: 'apps/workshop/src/modules/resolution/domain',
    entryFile: 'apps/workshop/src/modules/resolution/domain/index.ts',
    importPath: '@/modules/resolution/domain',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/resolution/domain/contracts.ts',
        importPath: '@/modules/resolution/domain/contracts',
      },
      {
        entryFile:
          'apps/workshop/src/modules/resolution/domain/graph.ts',
        importPath: '@/modules/resolution/domain/graph',
      },
    ],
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
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/domain/contracts.ts',
        importPath: '@/modules/review/domain/contracts',
      },
    ],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.review.server',
    sourceRoot: 'apps/workshop/src/modules/review/server',
    entryFile:
      'apps/workshop/src/modules/review/server/read-operations.ts',
    importPath: '@/modules/review/server/read-operations',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/server/asset-preview.ts',
        importPath: '@/modules/review/server/asset-preview',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/decision-operation.ts',
        importPath: '@/modules/review/server/decision-operation',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/drizzle-asset-persistence.ts',
        importPath:
          '@/modules/review/server/drizzle-asset-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/drizzle-read-persistence.ts',
        importPath:
          '@/modules/review/server/drizzle-read-persistence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/publication-read-operations.ts',
        importPath:
          '@/modules/review/server/publication-read-operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/review-access.ts',
        importPath: '@/modules/review/server/review-access',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/server/transport.ts',
        importPath: '@/modules/review/server/transport',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.review.ui',
    sourceRoot: 'apps/workshop/src/modules/review/ui',
    entryFile:
      'apps/workshop/src/modules/review/ui/review-page.tsx',
    importPath: '@/modules/review/ui/review-page',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewBadge.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewDiffSummary.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewDiffSummary',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewEntryView.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewEntryView',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/PublicationStatus.tsx',
        importPath:
          '@/modules/review/ui/display/PublicationStatus',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ResolutionEvidence.tsx',
        importPath:
          '@/modules/review/ui/display/ResolutionEvidence',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewDecision.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewDecision',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewShowcaseSection.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewShowcaseSection',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/LocatorLink.tsx',
        importPath:
          '@/modules/review/ui/display/LocatorLink',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/SeverityBadge.tsx',
        importPath:
          '@/modules/review/ui/display/SeverityBadge',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/RelationsPanel.tsx',
        importPath:
          '@/modules/review/ui/display/RelationsPanel',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewHero.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewHero',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/display/ReviewIndexNav.tsx',
        importPath:
          '@/modules/review/ui/display/ReviewIndexNav',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/publication-operations.tsx',
        importPath: '@/modules/review/ui/publication-operations',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/review-queue.tsx',
        importPath: '@/modules/review/ui/review-queue',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/review-notice.tsx',
        importPath: '@/modules/review/ui/review-notice',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/review-section-link.tsx',
        importPath: '@/modules/review/ui/review-section-link',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/text-diff-scope-hint.tsx',
        importPath: '@/modules/review/ui/text-diff-scope-hint',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.review.ui.data',
    sourceRoot: 'apps/workshop/src/modules/review/ui/data',
    entryFile:
      'apps/workshop/src/modules/review/ui/data/ReviewQueueData.tsx',
    importPath: '@/modules/review/ui/data/ReviewQueueData',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/data/ReviewPublicationData.tsx',
        importPath:
          '@/modules/review/ui/data/ReviewPublicationData',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/data/ReviewSubmissionData.tsx',
        importPath:
          '@/modules/review/ui/data/ReviewSubmissionData',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.review.ui.client',
    sourceRoot: 'apps/workshop/src/modules/review/ui/client',
    entryFile:
      'apps/workshop/src/modules/review/ui/client/ReviewDiffCompact.tsx',
    importPath:
      '@/modules/review/ui/client/ReviewDiffCompact',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/ReviewSubmissionModal.tsx',
        importPath:
          '@/modules/review/ui/client/ReviewSubmissionModal',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/publication-retry.tsx',
        importPath:
          '@/modules/review/ui/client/publication-retry',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/review-data-failure.tsx',
        importPath:
          '@/modules/review/ui/client/review-data-failure',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/decision-form.tsx',
        importPath:
          '@/modules/review/ui/client/decision-form',
      },
      {
        entryFile:
          'apps/workshop/src/modules/review/ui/client/inline-data-state.tsx',
        importPath:
          '@/modules/review/ui/client/inline-data-state',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.review.ui.routes',
    sourceRoot: 'apps/workshop/src/modules/review/ui/routes',
    entryFile: 'apps/workshop/src/modules/review/ui/routes/index.ts',
    importPath: '@/modules/review/ui/routes',
    runtimeKind: 'browser-safe',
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
        entryFile: 'apps/workshop/src/modules/shell/ui/text-code-editor/TextCodeEditor.tsx',
        importPath: '@/modules/shell/ui/text-code-editor/TextCodeEditor',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/text-code-editor/MarkdownCodeEditor.tsx',
        importPath: '@/modules/shell/ui/text-code-editor/MarkdownCodeEditor',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/text-code-editor/CssCodeEditor.tsx',
        importPath: '@/modules/shell/ui/text-code-editor/CssCodeEditor',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/MarkdownViewTabs.tsx',
        importPath: '@/modules/shell/ui/MarkdownViewTabs',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/WorkshopFailureDetails.tsx',
        importPath: '@/modules/shell/ui/WorkshopFailureDetails',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/WorkshopCopyErrorButton.tsx',
        importPath: '@/modules/shell/ui/WorkshopCopyErrorButton',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopOverlay.tsx',
        importPath: '@/modules/shell/ui/WorkshopOverlay',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopRouteError.tsx',
        importPath: '@/modules/shell/ui/WorkshopRouteError',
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
        entryFile: 'apps/workshop/src/modules/shell/ui/WorkshopNotificationProvider.tsx',
        importPath: '@/modules/shell/ui/WorkshopNotificationProvider',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopLoginAction.tsx',
        importPath: '@/modules/shell/ui/WorkshopLoginAction',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/WorkshopAccountSettingsDialog.tsx',
        importPath: '@/modules/shell/ui/WorkshopAccountSettingsDialog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopNotice.tsx',
        importPath: '@/modules/shell/ui/WorkshopNotice',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopNavigationLink.tsx',
        importPath: '@/modules/shell/ui/WorkshopNavigationLink',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/WorkshopHeaderActions.tsx',
        importPath: '@/modules/shell/ui/WorkshopHeaderActions',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopSectionHead.tsx',
        importPath: '@/modules/shell/ui/WorkshopSectionHead',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopHelpHint.tsx',
        importPath: '@/modules/shell/ui/WorkshopHelpHint',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/LoadingIcon.tsx',
        importPath: '@/modules/shell/ui/LoadingIcon',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/RefreshActionButton.tsx',
        importPath: '@/modules/shell/ui/RefreshActionButton',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopDataFailure.tsx',
        importPath: '@/modules/shell/ui/WorkshopDataFailure',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopStaleData.tsx',
        importPath: '@/modules/shell/ui/WorkshopStaleData',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/client-http.ts',
        importPath: '@/modules/shell/ui/client-http',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/roving-focus.ts',
        importPath: '@/modules/shell/ui/roving-focus',
      },
      {
        entryFile: 'apps/workshop/src/modules/shell/ui/use-directory-search-mode.ts',
        importPath: '@/modules/shell/ui/use-directory-search-mode',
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
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopListPager.tsx',
        importPath: '@/modules/shell/ui/WorkshopListPager',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/use-cursor-pages.tsx',
        importPath: '@/modules/shell/ui/use-cursor-pages',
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
          'apps/workshop/src/modules/validation/domain/contracts.ts',
        importPath: '@/modules/validation/domain/contracts',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/domain/published-authoring-snapshot.ts',
        importPath:
          '@/modules/validation/domain/published-authoring-snapshot',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/domain/submission-content.ts',
        importPath:
          '@/modules/validation/domain/submission-content',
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
          'apps/workshop/src/modules/validation/server/recovery.ts',
        importPath: '@/modules/validation/server/recovery',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/drizzle-catalog.ts',
        importPath: '@/modules/validation/server/drizzle-catalog',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/drizzle-submission-lineage.ts',
        importPath:
          '@/modules/validation/server/drizzle-submission-lineage',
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
          'apps/workshop/src/modules/validation/server/run-read.ts',
        importPath: '@/modules/validation/server/run-read',
      },
      {
        entryFile:
          'apps/workshop/src/modules/validation/server/ruleset-version.ts',
        importPath: '@/modules/validation/server/ruleset-version',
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
    id: 'workshop.blob.url-policy',
    sourceRoot: 'apps/workshop/src/platform/blob/url-policy',
    entryFile: 'apps/workshop/src/platform/blob/url-policy/index.ts',
    importPath: '@/platform/blob/url-policy',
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
          'apps/workshop/src/platform/blob/server/vercel-blob-read.ts',
        importPath: '@/platform/blob/server/vercel-blob-read',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-blob-adapter.ts',
        importPath: '@/platform/blob/server/r2-blob-adapter',
      },
      {
        entryFile:
          'apps/workshop/src/platform/blob/server/r2-blob-read.ts',
        importPath: '@/platform/blob/server/r2-blob-read',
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
    runtimeKind: 'client',
  },
  {
    id: 'workshop.image.components',
    sourceRoot: 'apps/workshop/src/platform/image/components',
    entryFile: 'apps/workshop/src/platform/image/components/index.ts',
    importPath: '#workshop/image-components',
    runtimeKind: 'client',
  },
  {
    id: 'workshop.observability',
    sourceRoot: 'apps/workshop/src/platform/observability',
    entryFile: 'apps/workshop/src/platform/observability/index.ts',
    importPath: '@/platform/observability',
    additionalEntries: [{
      entryFile: 'apps/workshop/src/platform/observability/support.ts',
      importPath: '@/platform/observability/support',
    }],
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.observability.client',
    sourceRoot: 'apps/workshop/src/platform/observability/client',
    entryFile: 'apps/workshop/src/platform/observability/client/index.ts',
    importPath: '@/platform/observability/client',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/observability/client/loader.ts',
        importPath: '@/platform/observability/client/loader',
      },
      {
        entryFile:
          'apps/workshop/src/platform/observability/client/error-reporting-preference.ts',
        importPath: '@/platform/observability/client/error-reporting-preference',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.observability.server',
    sourceRoot: 'apps/workshop/src/platform/observability/server',
    entryFile: 'apps/workshop/src/platform/observability/server/index.ts',
    importPath: '@/platform/observability/server',
    additionalEntries: [
      {
        entryFile:
          'apps/workshop/src/platform/observability/server/reporter.ts',
        importPath: '@/platform/observability/server/reporter',
      },
      {
        entryFile:
          'apps/workshop/src/platform/observability/server/failure-phase.ts',
        importPath: '@/platform/observability/server/failure-phase',
      },
    ],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.mutation-outcome',
    sourceRoot: 'apps/workshop/src/platform/mutation-outcome.ts',
    entryFile: 'apps/workshop/src/platform/mutation-outcome.ts',
    importPath: '@/platform/mutation-outcome',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.canonical-hash',
    sourceRoot: 'apps/workshop/src/platform/canonical-hash.ts',
    entryFile: 'apps/workshop/src/platform/canonical-hash.ts',
    importPath: '@/platform/canonical-hash',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.cloudflare-queue-api',
    sourceRoot: 'apps/workshop/src/platform/cloudflare-queue-api.ts',
    entryFile: 'apps/workshop/src/platform/cloudflare-queue-api.ts',
    importPath: '@/platform/cloudflare-queue-api',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.registry-metadata-queue.topology',
    sourceRoot:
      'apps/workshop/src/platform/registry-metadata-queue-topology.ts',
    entryFile:
      'apps/workshop/src/platform/registry-metadata-queue-topology.ts',
    importPath: '@/platform/registry-metadata-queue-topology',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.workflow-dispatch.policy',
    sourceRoot:
      'apps/workshop/src/platform/workflow-dispatch/policy.ts',
    entryFile:
      'apps/workshop/src/platform/workflow-dispatch/policy.ts',
    importPath: '@/platform/workflow-dispatch/policy',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.workflow-dispatch',
    sourceRoot: 'apps/workshop/src/platform/workflow-dispatch',
    entryFile: 'apps/workshop/src/platform/workflow-dispatch/index.ts',
    importPath: '@/platform/workflow-dispatch',
    additionalEntries: [{
      entryFile: 'apps/workshop/src/platform/workflow-dispatch/runtime.ts',
      importPath: '@/platform/workflow-dispatch/runtime',
    }],
    runtimeKind: 'server',
  },
  {
    id: 'workshop.providers.server',
    sourceRoot: 'apps/workshop/src/platform/providers',
    entryFile: 'apps/workshop/src/platform/providers/index.ts',
    importPath: '@/platform/providers',
    additionalEntries: [
      { entryFile: 'apps/workshop/src/platform/providers/cloudflare/cache-invalidation.ts', importPath: '#workshop/provider/cache-invalidation' },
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
          'apps/workshop/src/platform/providers/cloudflare/blob-config.ts',
        importPath: '#workshop/provider/blob-config',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/blob-read.ts',
        importPath: '#workshop/provider/blob-read',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/cache-headers.ts',
        importPath: '#workshop/provider/cache-headers',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/cleanup-queues.ts',
        importPath: '#workshop/provider/cleanup-queues',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/cleanup-queue-topology.ts',
        importPath: '@/platform/providers/cloudflare/cleanup-queue-topology',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/cleanup-consumers.ts',
        importPath: '@/platform/providers/cloudflare/cleanup-consumers',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/database.ts',
        importPath: '#workshop/provider/database',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/database-config.ts',
        importPath: '#workshop/provider/database-config',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/download-ranking-runtime.ts',
        importPath: '#workshop/provider/download-ranking-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/image-normalizer.ts',
        importPath: '#workshop/provider/image-normalizer',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/maintenance-request.ts',
        importPath: '@/platform/providers/cloudflare/maintenance-request',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/workflow-recovery.ts',
        importPath: '@/platform/providers/cloudflare/workflow-recovery',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/registry-metadata-consumer.ts',
        importPath:
          '@/platform/providers/cloudflare/registry-metadata-consumer',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/registry-metadata-queue.ts',
        importPath: '#workshop/provider/registry-metadata-queue',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/publication-image-verifier.ts',
        importPath: '#workshop/provider/publication-image-verifier',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/observability-server.ts',
        importPath: '#workshop/provider/observability-server',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/observability.ts',
        importPath: '@/platform/providers/cloudflare/observability',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/production-access.ts',
        importPath: '#workshop/provider/production-access',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/public-directory-request.ts',
        importPath: '#workshop/provider/public-directory-request',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/request-lifecycle.ts',
        importPath: '#workshop/provider/request-lifecycle',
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
          'apps/workshop/src/platform/providers/cloudflare/workflow-machine-route.ts',
        importPath: '#workshop/provider/workflow-machine-route',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/cloudflare/workflow-dispatch-provider.ts',
        importPath: '#workshop/provider/workflow-dispatch-provider',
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
          'apps/workshop/src/platform/providers/client/cloudflare/image.ts',
        importPath: '#workshop/provider/image',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/client/cloudflare/preview-worker.ts',
        importPath: '#workshop/provider/preview-worker',
      },
      {
        entryFile:
          'apps/workshop/src/platform/providers/client/cloudflare/graph-layout-worker.ts',
        importPath: '#workshop/provider/graph-layout-worker',
      },
    ],
    runtimeKind: 'client',
  },
  {
    id: 'workshop.database.contract',
    sourceRoot: 'apps/workshop/src/platform/database/contract',
    entryFile: 'apps/workshop/src/platform/database/contract/index.ts',
    importPath: '@/platform/database/contract',
    runtimeKind: 'server',
  },
  {
    id: 'workshop.database.schema',
    sourceRoot: 'apps/workshop/src/platform/database/schema',
    entryFile: 'apps/workshop/src/platform/database/schema/index.ts',
    importPath: '@/platform/database/schema',
    additionalEntries: [
      {
        entryFile: 'apps/workshop/src/platform/database/schema/catalog.ts',
        importPath: '@/platform/database/schema/catalog',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/blobs.ts',
        importPath: '@/platform/database/schema/blobs',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/authoring.ts',
        importPath: '@/platform/database/schema/authoring',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/packages.ts',
        importPath: '@/platform/database/schema/packages',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/profiles.ts',
        importPath: '@/platform/database/schema/profiles',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/projections.ts',
        importPath: '@/platform/database/schema/projections',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/publication.ts',
        importPath: '@/platform/database/schema/publication',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/quota.ts',
        importPath: '@/platform/database/schema/quota',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/review.ts',
        importPath: '@/platform/database/schema/review',
      },
      {
        entryFile:
          'apps/workshop/src/platform/database/schema/validation.ts',
        importPath: '@/platform/database/schema/validation',
      },
    ],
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
          'apps/workshop/src/platform/database/server/postgres-errors.ts',
        importPath: '@/platform/database/server/postgres-errors',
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
    id: 'workshop.http.if-none-match',
    sourceRoot: 'apps/workshop/src/platform/http/if-none-match.ts',
    entryFile: 'apps/workshop/src/platform/http/if-none-match.ts',
    importPath: '@/platform/http/if-none-match',
    runtimeKind: 'browser-safe',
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
    id: 'workshop.session-history',
    sourceRoot: 'apps/workshop/src/platform/browser/session-history.ts',
    entryFile: 'apps/workshop/src/platform/browser/session-history.ts',
    importPath: '@/platform/browser/session-history',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'workshop.maintenance',
    sourceRoot: 'apps/workshop/src/platform/maintenance',
    entryFile: 'apps/workshop/src/platform/maintenance/index.ts',
    importPath: '@/platform/maintenance',
    runtimeKind: 'browser-safe',
  },
]

const privateAreas: PrivateAreaDefinition[] = [
  { id: 'i18n.internal', sourceRoot: 'packages/i18n/src', runtimeKind: 'browser-safe' },
  { id: 'catalog-data.versions.build', sourceRoot: 'packages/catalog-data/src/versions', runtimeKind: 'build' },
  {
    id: 'shared.testing',
    sourceRoot: 'apps/wiki/src/shared/testing',
    runtimeKind: 'build',
  },
  {
    id: 'shared.styles',
    sourceRoot: 'apps/wiki/src/shared/styles',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog.changelog.internal',
    sourceRoot: 'apps/wiki/src/modules/catalog/changelog/internal',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog.publishing.assets',
    sourceRoot: 'apps/wiki/src/modules/catalog/publishing/server/assets',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'generated.catalog',
    sourceRoot: 'packages/catalog-data/generated/catalog',
    runtimeKind: 'generated',
  },
  {
    id: 'catalog-data.term-summaries.contract',
    sourceRoot: 'packages/catalog-data/src/terms/term-summary-contract.ts',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog-data.term-summaries.prompt',
    sourceRoot: 'packages/catalog-data/src/terms/term-summary-prompt.ts',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'catalog.applause.server.redis.scripts',
    sourceRoot: 'apps/wiki/src/modules/catalog/applause/server/redis/scripts',
    runtimeKind: 'browser-safe',
  },
  {
    id: 'generated.public',
    sourceRoot: 'packages/catalog-data/generated/public',
    runtimeKind: 'generated',
  },
  {
    id: 'catalog-data.workshop-card-manifest-build',
    sourceRoot: 'packages/catalog-data/src/workshop/card-manifests/build',
    runtimeKind: 'build',
  },
  {
    id: 'ui.select-control-styles',
    sourceRoot: 'packages/ui/src/lib/select-control-styles.ts',
    runtimeKind: 'browser-safe',
  }
];

const testSupportEntries: TestSupportEntryDefinition[] = [
  { id: 'workshop.test.vinext-cdn-admission', entryFile: 'apps/workshop/tooling/testing/vinext-cdn-admission.ts', importPath: '#test/vinext-cdn-admission' },
  {
    id: 'workshop.test.dymod-archive-fixtures',
    entryFile: 'apps/workshop/tooling/testing/dymod-archive-fixtures.ts',
    importPath: '#test/dymod-archive-fixtures',
  },
  {
    id: 'workshop.test.pglite-database',
    entryFile: 'apps/workshop/tooling/testing/pglite-database.ts',
    importPath: '#test/pglite-database',
  },
  {
    id: 'workshop.test.local-preview-context',
    entryFile: 'apps/workshop/tooling/testing/local-preview-context.ts',
    importPath: '#test/local-preview-context',
  },
  {
    id: 'workshop.test.publication-artifact-fixtures',
    entryFile: 'apps/workshop/tooling/testing/publication-artifact-fixtures.ts',
    importPath: '#test/publication-artifact-fixtures',
  },
  {
    id: 'workshop.test.query-log',
    entryFile: 'apps/workshop/tooling/testing/query-log.ts',
    importPath: '#test/query-log',
  },
  {
    id: 'workshop.test.validation-catalog',
    entryFile: 'apps/workshop/tooling/testing/validation-catalog.ts',
    importPath: '#test/validation-catalog',
  },
  {
    id: 'workshop.test.workshop-modal-asset-fixture',
    entryFile:
      'apps/workshop/tooling/testing/workshop-modal-asset-fixture.ts',
    importPath: '#test/workshop-modal-asset-fixture',
  },
];

const retiredSourceRoots: readonly string[] = [
    'apps/wiki/src/applause',
    'apps/wiki/src/assets',
    'apps/wiki/src/auth',
    'apps/wiki/src/components',
    'apps/wiki/src/config',
    'apps/wiki/src/domain',
    'apps/wiki/src/hooks',
    'apps/wiki/src/lib',
    'apps/wiki/src/navigation',
    'apps/wiki/src/server',
    'apps/wiki/src/test',
    'apps/wiki/src/widget',
  ];

const legacyAllowedEntryEdges: AllowedEntryEdge[] = [
  { from: 'catalog.opening.contracts', to: 'schema.text' },
  { from: 'catalog.opening.contracts', to: 'schema.versioned-envelope' },
  { from: 'catalog.opening.contracts', to: 'schema.canonical-json' },
  { from: 'catalog.opening.contracts', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.modal.embed.protocol', to: 'catalog.opening.contracts' },
  { from: 'catalog-data.opening', to: 'catalog.opening.contracts' },
  { from: 'catalog-data.opening', to: 'catalog-data.opening-contracts' },
  { from: 'catalog-data.opening', to: 'catalog.versioning' },
  { from: 'catalog-data.opening-contracts', to: 'catalog.versioning' },
  { from: 'catalog-data.opening-build', to: 'catalog-data.source-json' },
  { from: 'catalog-data.opening-build', to: 'catalog-data.opening-contracts' },
  { from: 'catalog-data.opening-build', to: 'catalog-data.paths' },
  { from: 'catalog-data.opening-build', to: 'catalog.versioning' },
  { from: 'catalog-data.opening-build', to: 'catalog-data.workshop-card-manifest-build' },
  { from: 'catalog-data.opening-build', to: 'catalog-data.workshop-card-manifests-definition' },
  { from: 'catalog-data.versions.build', to: 'catalog-data.opening-build' },
  { from: 'catalog-data.versions.build', to: 'catalog-data.workshop-card-manifest-build' },
  { from: 'catalog-data.versions.build', to: 'catalog-data.workshop-card-manifests-definition' },
  { from: 'catalog-data.versions.build', to: 'catalog-data.paths' },
  { from: 'catalog-data.versions.build', to: 'catalog.versioning' },
  { from: 'catalog-data.versions.build', to: 'catalog.images' },
  { from: 'catalog-data.paths', to: 'catalog.versioning' },
  { from: 'scripts.character-creator', to: 'catalog.versioning' },
  { from: 'catalog.modal.embed.protocol', to: 'catalog.versioning' },
  { from: 'catalog-data.workshop-card-manifests', to: 'catalog-data.workshop-card-manifests-definition' },
  { from: 'catalog-data.workshop-card-manifest-build', to: 'catalog-data.workshop-card-manifests-definition' },
  { from: 'catalog-data.workshop-card-manifests-definition', to: 'catalog.versioning' },
  { from: 'catalog-data.workshop-card-manifests-definition', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.authoring.ui', to: 'workshop.registry.ui' },
  { from: 'workshop.registry.ui', to: 'catalog.opening.contracts' },
  { from: 'scripts.character-creator', to: 'platform.embed' },
  { from: 'scripts.character-creator', to: 'catalog.modal.embed.protocol' },
  { from: 'scripts.character-creator', to: 'ui.tokens' },
  { from: 'scripts.character-creator', to: 'catalog.opening.contracts' },
  { from: 'scripts.character-creator', to: 'catalog-data.opening' },
  { from: 'scripts.character-creator', to: 'scripts.workshop.tavern' },
  { from: 'scripts.character-creator', to: 'platform.embedded' },
  { from: 'scripts.character-creator', to: 'schema.canonical-json' },
  { from: 'scripts.character-creator', to: 'schema.versioned-envelope' },
  { from: 'workshop.content.domain', to: 'catalog.opening.contracts' },
  { from: 'workshop.content-diff.server', to: 'catalog.opening.contracts' },
  { from: 'workshop.review.domain', to: 'catalog.opening.contracts' },
  { from: 'workshop.validation.domain', to: 'catalog.opening.contracts' },
  { from: 'workshop.validation.server', to: 'catalog.opening.contracts' },
  { from: 'workshop.authoring.domain', to: 'catalog.opening.contracts' },
  { from: 'workshop.authoring.ui', to: 'catalog.opening.contracts' },
  { from: 'workshop.registry.domain', to: 'catalog.opening.contracts' },
  { from: 'workshop.registry.server', to: 'catalog.opening.contracts' },
  { from: 'workshop.registry.server', to: 'workshop.access.server' },
  { from: 'workshop.registry.ui.client', to: 'catalog.opening.contracts' },
  { from: 'ui.native-select', to: 'ui.select-control-styles' },
  { from: 'ui.select', to: 'ui.select-control-styles' },
  { from: 'ui.topbar', to: 'ui.popover' },
  { from: 'ui.search-mode', to: 'ui.button' },
  { from: 'catalog.gallery.client', to: 'ui.search-mode' },
  { from: 'workshop.registry.ui.client', to: 'ui.search-mode' },
  { from: 'workshop.shell.ui', to: 'ui.search-mode' },
  { from: 'ui.topbar', to: 'ui.cn' },
  { from: 'ui.topbar', to: 'ui.grid-reflow' },
  { from: 'ui.sidebar-state', to: 'ui.grid-reflow' },
  { from: 'ui.live-grid-reflow', to: 'ui.grid-reflow' },
  { from: 'ui.use-document-shuffle-seed', to: 'ui.stable-random' },
  { from: 'catalog.gallery.client', to: 'ui.topbar' },
  { from: 'catalog.gallery.client', to: 'ui.sidebar-state' },
  { from: 'catalog.gallery.client', to: 'ui.page-scroll-progress' },
  { from: 'catalog.gallery.client', to: 'ui.stable-random' },
  { from: 'catalog.gallery.client', to: 'ui.use-document-shuffle-seed' },
  { from: 'catalog.gallery.ui', to: 'ui.grid-reflow' },
  { from: 'catalog.gallery.ui', to: 'ui.live-grid-reflow' },
  { from: 'workshop.registry.domain', to: 'ui.stable-random' },
  { from: 'workshop.registry.ui.client', to: 'ui.grid-reflow' },
  { from: 'workshop.registry.ui.client', to: 'ui.live-grid-reflow' },
  { from: 'workshop.registry.ui.client', to: 'ui.reveal' },
  { from: 'workshop.registry.ui.client', to: 'ui.app-entrance' },
  { from: 'workshop.shell.ui', to: 'ui.app-entrance' },
  { from: 'workshop.registry.ui.client', to: 'ui.grid-geometry' },
  { from: 'workshop.registry.ui.client', to: 'ui.page-scroll-progress' },
  { from: 'workshop.registry.ui.client', to: 'ui.use-document-shuffle-seed' },
  { from: 'workshop.shell.ui', to: 'ui.sidebar-state' },
  { from: 'workshop.shell.ui', to: 'ui.topbar' },
  { from: 'workshop.registry.ui.client', to: 'ui.toggle-group' },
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
  { from: 'catalog.preferences.ui', to: 'shared.ui' },
  { from: 'catalog.character.ui', to: 'shared.ui' },
  { from: 'catalog.gallery.server', to: 'catalog.versioning' },
  { from: 'catalog.gallery.server', to: 'catalog.version.server' },
  { from: 'catalog.gallery.server', to: 'catalog.character.query' },
  { from: 'catalog.gallery.server', to: 'catalog.character.domain' },
  { from: 'catalog.gallery.server', to: 'catalog.character.contracts' },
  { from: 'catalog.gallery.server', to: 'catalog.gallery.contracts' },
  { from: 'catalog.gallery.server', to: 'catalog.search' },
  { from: 'catalog.gallery.server', to: 'catalog.applause.protocol' },
  { from: 'catalog.gallery.server', to: 'catalog.applause.server' },
  { from: 'catalog.gallery.contracts', to: 'catalog.applause.protocol' },
  { from: 'catalog.gallery.contracts', to: 'catalog.character.domain' },
  { from: 'catalog.gallery.contracts', to: 'catalog.character.contracts' },
  { from: 'catalog.gallery.contracts', to: 'catalog.preferences.domain' },
  { from: 'catalog.gallery.client', to: 'catalog.versioning' },
  { from: 'catalog.gallery.client', to: 'catalog.character.domain' },
  { from: 'catalog.gallery.client', to: 'catalog.search' },
  { from: 'catalog.gallery.client', to: 'catalog.applause.domain' },
  { from: 'catalog.gallery.client', to: 'catalog.applause.client' },
  { from: 'catalog.gallery.client', to: 'catalog.applause.protocol' },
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
  { from: 'catalog.gallery.ui', to: 'catalog.character.contracts' },
  { from: 'catalog.gallery.ui', to: 'catalog.character.routes' },
  { from: 'catalog.gallery.ui', to: 'catalog.character.ui' },
  { from: 'catalog.gallery.ui', to: 'catalog.applause.ui' },
  // The grid sizes the weekly group's placeholder span from the shared Top-N cap.
  { from: 'catalog.gallery.ui', to: 'catalog.applause.domain' },
  { from: 'catalog.gallery.ui', to: 'catalog.preferences.ui' },
  { from: 'catalog.gallery.ui', to: 'catalog.preferences.domain' },
  { from: 'catalog.gallery.ui', to: 'catalog.gallery.contracts' },
  { from: 'catalog.gallery.ui', to: 'shared.ui' },
  { from: 'catalog.gallery.modal-opening', to: 'catalog.versioning' },
  { from: 'catalog.gallery.modal-opening', to: 'catalog.character.domain' },
  { from: 'catalog.gallery.modal-opening', to: 'catalog.character.contracts' },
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
  { from: 'catalog.modal.client', to: 'catalog.modal.frame' },
  { from: 'catalog.modal.loading', to: 'catalog.modal.layout' },
  { from: 'catalog.modal.loading', to: 'catalog.modal.client' },
  { from: 'catalog.modal.loading', to: 'catalog.modal.contracts' },
  { from: 'catalog.modal.loading', to: 'catalog.character.contracts' },
  { from: 'catalog.modal.loading', to: 'catalog.character.ui' },
  { from: 'catalog.modal.loading', to: 'shared.ui' },
  { from: 'catalog.modal.embed.routes', to: 'catalog.modal.contracts' },
  { from: 'catalog.modal.embed.routes', to: 'catalog.versioning' },
  { from: 'catalog.modal.embed.routes', to: 'catalog.character.routes' },
  { from: 'catalog.modal.embed.routes', to: 'catalog.lore.domain' },
  { from: 'catalog.modal.embed.routes', to: 'catalog.lore.routes' },
  { from: 'catalog.modal.embed.client', to: 'catalog.modal.contracts' },
  { from: 'catalog.modal.embed.client', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.modal.embed.client', to: 'catalog.modal.embed.routes' },
  { from: 'catalog.modal.embed.client', to: 'catalog.embed.ui.modal-bridge' },
  { from: 'catalog.modal.embed.ui', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.embed.ui.modal-bridge', to: 'catalog.modal.embed.protocol' },
  {
    from: 'catalog.modal.embed.ui',
    to: 'catalog.embed.ui.theme-bootstrap',
  },
  {
    from: 'catalog.embed.ui.theme-bootstrap',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'catalog.modal.asset', to: 'catalog.character.domain' },
  { from: 'catalog.modal.asset', to: 'catalog.images' },
  { from: 'catalog.modal.asset', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.modal.asset', to: 'catalog.versioning' },
  { from: 'catalog.modal.asset', to: 'schema.versioned-envelope' },
  { from: 'catalog.modal.entry', to: 'catalog.modal.layout' },
  { from: 'catalog.modal.entry', to: 'catalog.modal.frame' },
  { from: 'catalog.modal.entry', to: 'catalog.modal.media' },
  { from: 'catalog.modal.entry', to: 'catalog.modal.vertical-cover' },
  { from: 'catalog.modal.portrait-controls', to: 'catalog.modal.media' },
  { from: 'catalog.modal.vertical-cover', to: 'catalog.modal.layout' },
  { from: 'catalog.modal.vertical-cover', to: 'catalog.modal.media' },
  { from: 'catalog.modal.frame', to: 'catalog.terms.popover' },
  { from: 'catalog.modal.media', to: 'catalog.modal.frame' },
  { from: 'catalog.modal.server', to: 'catalog.versioning' },
  { from: 'catalog.modal.server', to: 'catalog.character.domain' },
  { from: 'catalog.modal.server', to: 'catalog.character.routes' },
  { from: 'catalog.modal.server', to: 'catalog.character.query' },
  { from: 'catalog.modal.server', to: 'catalog.character-detail.server' },
  { from: 'catalog.modal.server', to: 'catalog.version.server' },
  { from: 'catalog.modal.server', to: 'catalog.lore.domain' },
  { from: 'catalog.modal.server', to: 'catalog.lore.query' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.layout' },
  { from: 'catalog.modal.ui', to: 'catalog.versioning' },
  { from: 'catalog.modal.ui', to: 'catalog.character.domain' },
  { from: 'catalog.modal.ui', to: 'catalog.character.contracts' },
  { from: 'catalog.modal.ui', to: 'catalog.character.routes' },
  { from: 'catalog.modal.ui', to: 'catalog.character.ui' },
  { from: 'catalog.modal.ui', to: 'catalog.images' },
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
  { from: 'catalog.modal.ui', to: 'catalog.modal.entry' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.frame' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.media' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.portrait-controls' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.vertical-cover' },
  { from: 'catalog.modal.ui', to: 'catalog.embed.ui.modal-bridge' },
  { from: 'catalog.modal.ui', to: 'catalog.modal.embed.routes' },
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
  { from: 'catalog.publishing.server', to: 'catalog.publishing.config' },
  { from: 'catalog.sharing.modal-opening', to: 'catalog.sharing.domain' },
  { from: 'catalog.sharing.modal-opening', to: 'catalog.modal.contracts' },
  { from: 'catalog.sharing.modal-opening', to: 'catalog.modal.client' },
  { from: 'catalog.terms.popover.markdown', to: 'catalog.terms.domain' },
  { from: 'catalog.terms.popover.markdown', to: 'catalog.terms.popover' },
  { from: 'catalog.terms.popover.markdown', to: 'shared.ui' },
  { from: 'catalog.terms.popover.markdown', to: 'ui.markdown' },
  { from: 'platform.http.server', to: 'platform.http' },
  { from: 'platform.redis.server', to: 'platform.redis' },
  { from: 'auth.session.server', to: 'auth.config' },
  { from: 'auth.session.server', to: 'platform.http' },
  { from: 'auth.discord-oauth.server', to: 'auth.config' },
  { from: 'auth.discord-oauth.server', to: 'platform.http' },
  { from: 'auth.discord-oauth.server', to: 'platform.http.server' },
  { from: 'auth.embed-session.server', to: 'auth.session.server' },
  { from: 'auth.embed-session.server', to: 'platform.http' },
  { from: 'auth.embed-session.server', to: 'platform.http.server' },
  { from: 'auth.embed-session.server', to: 'platform.redis.server' },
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
  { from: 'catalog.data.server', to: 'catalog.versioning' },
  { from: 'catalog.data.server', to: 'catalog.character.domain' },
  { from: 'catalog.data.server', to: 'catalog.lore.domain' },
  { from: 'catalog.data.server', to: 'catalog.fortune.domain' },
  { from: 'catalog.data.server', to: 'generated.catalog' },
  { from: 'catalog.character.domain', to: 'catalog.versioning' },
  { from: 'catalog.character.domain', to: 'catalog.images' },
  { from: 'catalog.character.routes', to: 'catalog.versioning' },
  { from: 'catalog.character.routes', to: 'catalog.character.domain' },
  { from: 'catalog.character.query', to: 'catalog.versioning' },
  { from: 'catalog.character.query', to: 'catalog.data.server' },
  { from: 'catalog.character.query', to: 'catalog.character.domain' },
  { from: 'catalog.character.query', to: 'catalog.character.routes' },
  { from: 'catalog.character.query', to: 'catalog.images.server' },
  { from: 'catalog.character.query', to: 'catalog.version.server' },
  { from: 'catalog.character.query', to: 'platform.assets' },
  { from: 'catalog.character.contracts', to: 'catalog.character.domain' },
  { from: 'catalog.character.ui', to: 'catalog.versioning' },
  { from: 'catalog.character.ui', to: 'catalog.character.domain' },
  { from: 'catalog.character.ui', to: 'catalog.character.contracts' },
  { from: 'catalog.lore.domain', to: 'catalog.versioning' },
  { from: 'catalog.lore.domain', to: 'catalog.images' },
  { from: 'catalog.lore.routes', to: 'catalog.versioning' },
  { from: 'catalog.lore.routes', to: 'catalog.lore.domain' },
  { from: 'catalog.lore.query', to: 'catalog.versioning' },
  { from: 'catalog.lore.query', to: 'catalog.data.server' },
  { from: 'catalog.lore.query', to: 'catalog.lore.domain' },
  { from: 'catalog.lore.query', to: 'catalog.lore.routes' },
  { from: 'catalog.lore.query', to: 'catalog.images.server' },
  { from: 'catalog.lore.query', to: 'catalog.version.server' },
  { from: 'catalog.lore.ui', to: 'catalog.versioning' },
  { from: 'catalog.lore.ui', to: 'catalog.lore.domain' },
  { from: 'catalog.lore.ui', to: 'catalog.lore.routes' },
  { from: 'catalog.lore.ui', to: 'shared.ui' },
  { from: 'catalog.fortune.domain', to: 'catalog.versioning' },
  { from: 'catalog.fortune.routes', to: 'catalog.versioning' },
  { from: 'catalog.fortune.query', to: 'catalog.versioning' },
  { from: 'catalog.fortune.query', to: 'catalog.version.server' },
  { from: 'catalog.fortune.query', to: 'catalog.data.server' },
  { from: 'catalog.fortune.query', to: 'catalog.fortune.domain' },
  { from: 'catalog.fortune.query', to: 'catalog.fortune.routes' },
  { from: 'catalog.fortune.ui', to: 'catalog.versioning' },
  { from: 'catalog.fortune.ui', to: 'catalog.fortune.domain' },
  { from: 'catalog.fortune.ui', to: 'shared.ui' },
  { from: 'catalog.terms.domain', to: 'catalog.versioning' },
  { from: 'catalog.terms.domain', to: 'catalog.character.domain' },
  { from: 'catalog.terms.domain', to: 'catalog.character.routes' },
  { from: 'catalog.terms.domain', to: 'catalog.lore.domain' },
  { from: 'catalog.terms.domain', to: 'catalog.lore.routes' },
  { from: 'catalog.terms.index', to: 'catalog.versioning' },
  { from: 'catalog.terms.index', to: 'catalog.character.domain' },
  { from: 'catalog.terms.index', to: 'catalog.character.routes' },
  { from: 'catalog.terms.index', to: 'catalog.lore.domain' },
  { from: 'catalog.terms.index', to: 'catalog.lore.routes' },
  { from: 'catalog.terms.index', to: 'catalog.terms.domain' },
  { from: 'catalog.terms.popover', to: 'catalog.versioning' },
  { from: 'catalog.terms.popover', to: 'catalog.character.domain' },
  { from: 'catalog.terms.popover', to: 'catalog.character.routes' },
  { from: 'catalog.terms.popover', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.terms.popover', to: 'catalog.lore.domain' },
  { from: 'catalog.terms.popover', to: 'catalog.lore.routes' },
  { from: 'catalog.terms.popover', to: 'catalog.terms.domain' },
  { from: 'catalog.terms.widget', to: 'catalog.terms.domain' },
  { from: 'catalog.terms.widget', to: 'catalog.terms.index' },
  { from: 'catalog.terms.widget', to: 'catalog.terms.popover' },
  { from: 'catalog.terms.widget', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.terms.widget', to: 'platform.embed' },
  { from: 'catalog.terms.widget', to: 'platform.embedded' },
  { from: 'catalog.terms.widget', to: 'scripts.workshop.tavern' },
  { from: 'catalog.applause.domain', to: 'catalog.character.domain' },
  { from: 'catalog.applause.application', to: 'catalog.character.domain' },
  { from: 'catalog.applause.application', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.application', to: 'catalog.character.contracts' },
  { from: 'catalog.applause.protocol', to: 'catalog.character.domain' },
  { from: 'catalog.applause.protocol', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.client', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.client', to: 'catalog.character.domain' },
  { from: 'catalog.applause.client', to: 'catalog.applause.application' },
  { from: 'catalog.applause.client', to: 'catalog.applause.protocol' },
  { from: 'catalog.applause.client', to: 'auth.client' },
  { from: 'catalog.applause.ui', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.ui', to: 'catalog.character.domain' },
  { from: 'catalog.applause.ui', to: 'catalog.applause.application' },
  { from: 'catalog.applause.ui', to: 'catalog.applause.protocol' },
  { from: 'catalog.applause.ui', to: 'catalog.applause.client' },
  { from: 'catalog.applause.ui', to: 'auth.client' },
  { from: 'catalog.applause.ui', to: 'catalog.character.ui' },
  { from: 'catalog.applause.ui', to: 'catalog.preferences.client' },
  { from: 'catalog.applause.ui', to: 'catalog.versioning' },
  { from: 'catalog.applause.ui', to: 'platform.image.client' },
  { from: 'catalog.applause.ui', to: 'shared.ui' },
  { from: 'catalog.applause.embed', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.embed', to: 'catalog.character.domain' },
  { from: 'catalog.applause.embed', to: 'catalog.applause.application' },
  { from: 'catalog.applause.embed', to: 'catalog.applause.protocol' },
  { from: 'catalog.applause.embed', to: 'catalog.applause.client' },
  { from: 'catalog.applause.embed', to: 'catalog.applause.ui' },
  { from: 'catalog.applause.embed', to: 'auth.client' },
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
  { from: 'catalog.applause.server', to: 'catalog.data.server' },
  { from: 'catalog.applause.server', to: 'catalog.versioning' },
  { from: 'catalog.applause.server', to: 'catalog.character.contracts' },
  { from: 'catalog.applause.server', to: 'catalog.character.query' },
  { from: 'catalog.applause.server', to: 'catalog.character.routes' },
  { from: 'catalog.applause.build', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.build', to: 'catalog.applause.server.redis.scripts' },
  { from: 'catalog.applause.server.redis.scripts', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.widget', to: 'catalog.applause.domain' },
  { from: 'catalog.applause.widget', to: 'catalog.applause.protocol' },
  { from: 'catalog.applause.widget', to: 'platform.embed' },
  { from: 'catalog.applause.widget', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.applause.widget', to: 'platform.embedded' },
  { from: 'platform.embed', to: 'catalog.modal.embed.protocol' },
  { from: 'catalog.modal.embed.protocol', to: 'catalog.images' },
  { from: 'catalog.sharing.domain', to: 'catalog.versioning' },
  { from: 'catalog.sharing.domain', to: 'catalog.character.domain' },
  { from: 'catalog.sharing.domain', to: 'catalog.character.routes' },
  { from: 'catalog.sharing.domain', to: 'catalog.lore.domain' },
  { from: 'catalog.sharing.domain', to: 'catalog.lore.routes' },
  { from: 'catalog.sharing.client', to: 'catalog.versioning' },
  { from: 'catalog.sharing.client', to: 'catalog.character.domain' },
  { from: 'catalog.sharing.client', to: 'catalog.character.routes' },
  { from: 'catalog.sharing.client', to: 'catalog.lore.domain' },
  { from: 'catalog.sharing.client', to: 'catalog.lore.routes' },
  { from: 'catalog.sharing.client', to: 'catalog.sharing.domain' },
  { from: 'catalog.sharing.ui', to: 'catalog.versioning' },
  { from: 'catalog.sharing.ui', to: 'catalog.character.domain' },
  { from: 'catalog.sharing.ui', to: 'catalog.character.routes' },
  { from: 'catalog.sharing.ui', to: 'catalog.lore.domain' },
  { from: 'catalog.sharing.ui', to: 'catalog.lore.routes' },
  { from: 'catalog.sharing.ui', to: 'catalog.sharing.domain' },
  { from: 'catalog.sharing.ui', to: 'catalog.sharing.client' },
  { from: 'catalog.sharing.ui', to: 'catalog.publishing.metadata' },
  { from: 'catalog.sharing.server', to: 'catalog.versioning' },
  { from: 'catalog.sharing.server', to: 'catalog.character.domain' },
  { from: 'catalog.sharing.server', to: 'catalog.character.routes' },
  { from: 'catalog.sharing.server', to: 'catalog.character.query' },
  { from: 'catalog.sharing.server', to: 'catalog.version.server' },
  { from: 'catalog.sharing.server', to: 'catalog.lore.domain' },
  { from: 'catalog.sharing.server', to: 'catalog.lore.routes' },
  { from: 'catalog.sharing.server', to: 'catalog.lore.query' },
  { from: 'catalog.sharing.server', to: 'catalog.sharing.domain' },
  { from: 'catalog.sharing.server', to: 'platform.http' },
  { from: 'catalog.sharing.server', to: 'platform.http.server' },
  { from: 'catalog.sharing.server', to: 'platform.redis.server' },
  { from: 'catalog.sharing.server', to: 'catalog.publishing.metadata' },
  { from: 'generated.catalog', to: 'catalog.versioning' },
  { from: 'generated.catalog', to: 'catalog.character.domain' },
  { from: 'generated.catalog', to: 'catalog.lore.domain' },
  { from: 'generated.catalog', to: 'catalog.fortune.domain' },
  { from: 'catalog.version.server', to: 'catalog.versioning' },
];

// Keep family membership explicit instead of deriving it from the registered
// entry arrays: a new area remains denied until this policy is deliberately
// extended.
const uiEntryFamilySourceIds = [
  'shared.ui',
  'platform.http',
  'platform.http.server',
  'platform.redis',
  'platform.redis.server',
  'auth.config',
  'auth.client',
  'auth.ui',
  'auth.session.server',
  'auth.discord-oauth.server',
  'auth.embed-session.server',
  'auth.external-embed.server',
  'auth.dpop-consumer.server',
  'auth.server',
  'auth.server.principal',
  'catalog.character.query',
  'catalog.character.ui',
  'catalog.character.contracts',
  'catalog.lore.query',
  'catalog.lore.ui',
  'catalog.fortune.routes',
  'catalog.fortune.query',
  'catalog.fortune.ui',
  'catalog.applause.application',
  'catalog.applause.client',
  'catalog.applause.ui',
  'catalog.applause.embed',
  'catalog.applause.server',
  'catalog.applause.build',
  'catalog.sharing.domain',
  'catalog.sharing.client',
  'catalog.sharing.ui',
  'catalog.sharing.server',
  'catalog.sharing.modal-opening',
  'catalog.preferences.domain',
  'catalog.preferences.migration',
  'catalog.preferences.client',
  'catalog.preferences.ui',
  'catalog.gallery.server',
  'catalog.gallery.contracts',
  'catalog.gallery.client',
  'catalog.gallery.ui',
  'catalog.gallery.modal-opening',
  'catalog.character-detail.server',
  'catalog.character-detail.ui',
  'catalog.modal.contracts',
  'catalog.modal.routes',
  'catalog.modal.client',
  'catalog.modal.loading',
  'catalog.modal.embed.routes',
  'catalog.modal.embed.client',
  'catalog.modal.embed.ui',
  'catalog.modal.server',
  'catalog.modal.ui',
  'catalog.changelog.server',
  'catalog.changelog.client',
  'catalog.changelog.ui',
  'catalog.changelog.modal-opening',
  'catalog.publishing.server',
  'catalog.publishing.metadata',
  'catalog.publishing.config',
  'catalog.terms.ui',
  'platform.analytics',
  'platform.assets',
  'platform.fonts',
  'platform.image',
  'platform.image.client',
  'platform.providers.server',
  'platform.providers.client',
  'catalog.client-data.domain',
  'catalog.client-data.client',
  'catalog.client-data.server',
  'catalog.agent-knowledge.client',
  'catalog.agent-knowledge.server',
  'catalog.search.core',
  'catalog.search.client',
  'catalog.search.server',
  'catalog.lore.client',
  'catalog.fortune.client',
  'catalog.fortune.contracts',
  'scripts.workshop.tavern',
  'catalog.versioning',
  'catalog.character.domain',
  'catalog.character.routes',
  'catalog.lore.domain',
  'catalog.lore.routes',
  'catalog.fortune.domain',
  'catalog.images',
  'catalog.search',
  'catalog.terms.domain',
  'catalog.terms.index',
  'catalog.terms.popover',
  'catalog.terms.popover.markdown',
  'catalog.applause.domain',
  'catalog.applause.protocol',
  'catalog.modal.embed.protocol',
  'catalog.embed.ui.theme-bootstrap',
  'platform.embedded',
  'catalog.terms.widget',
  'catalog.applause.widget',
  'platform.embed',
  'catalog.data.server',
  'catalog-data.image-normalizer',
  'catalog-data.artifacts',
  'catalog-data.search-metadata',
  'catalog-data.paths',
  'catalog-data.term-summaries',
  'catalog-data.workshop-card-manifests',
  'catalog-data.workshop-character-pools',
  'ui.account-settings-dialog',
  'ui.badge',
  'ui.breadcrumb',
  'ui.button',
  'ui.checkbox',
  'ui.dialog',
  'ui.drawer',
  'ui.field',
  'ui.feedback',
  'ui.input',
  'ui.input-group',
  'ui.intent-prefetch-link',
  'ui.image',
  'ui.image-client',
  'ui.image-components',
  'ui.image-handoff',
  'ui.image-next',
  'ui.label',
  'ui.legal-consent',
  'ui.mobile-shell',
  'ui.native-select',
  'ui.popover',
  'ui.select',
  'ui.scroll-to-top-on-navigation',
  'ui.separator',
  'ui.sheet',
  'ui.textarea',
  'ui.theme',
  'ui.toast',
  'ui.toggle',
  'ui.toggle-group',
  'ui.window-virtualizer',
  'ui.reveal',
  'ui.reveal-styles',
  'ui.app-entrance',
  'ui.app-entrance-styles',
  'ui.skeleton-styles',
  'ui.grid-geometry',
  'ui.cn',
  'ui.tokens',
  'ui.theme-styles',
  'ui.mobile-shell-styles',
  'ui.account-settings-dialog-styles',
  'ui.dialog-styles',
  'ui.drawer-styles',
  'ui.toast-styles',
  'ui.legal-consent-styles',
] as const;

const uiEntryFamilyTargetIds = [
  'ui.account-settings-dialog',
  'ui.badge',
  'ui.breadcrumb',
  'ui.button',
  'ui.checkbox',
  'ui.dialog',
  'ui.drawer',
  'ui.field',
  'ui.feedback',
  'ui.input',
  'ui.input-group',
  'ui.intent-prefetch-link',
  'ui.image',
  'ui.image-client',
  'ui.image-components',
  'ui.image-handoff',
  'ui.image-next',
  'ui.label',
  'ui.legal-consent',
  'ui.mobile-shell',
  'ui.native-select',
  'ui.popover',
  'ui.select',
  'ui.scroll-to-top-on-navigation',
  'ui.separator',
  'ui.sheet',
  'ui.textarea',
  'ui.theme',
  'ui.toast',
  'ui.toggle',
  'ui.toggle-group',
  'ui.window-virtualizer',
  'ui.reveal',
  'ui.reveal-styles',
  'ui.app-entrance',
  'ui.app-entrance-styles',
  'ui.skeleton-styles',
  'ui.grid-geometry',
  'ui.cn',
  'ui.tokens',
  'ui.theme-styles',
  'ui.mobile-shell-styles',
  'ui.account-settings-dialog-styles',
  'ui.dialog-styles',
  'ui.drawer-styles',
  'ui.toast-styles',
  'ui.legal-consent-styles',
] as const;

const cloudflareWafAllowedEdges: AllowedEntryEdge[] = [
  { from: 'cloudflare-waf.rules', to: 'cloudflare-waf.fingerprint' },
  { from: 'cloudflare-waf.waf-client', to: 'cloudflare-waf.rules' },
  { from: 'cloudflare-waf.sync', to: 'cloudflare-waf.rules' },
  { from: 'cloudflare-waf.sync', to: 'cloudflare-waf.waf-client' },
];

const monitoringAllowedEdges: AllowedEntryEdge[] = [
  { from: 'monitoring.failure-phase', to: 'monitoring.tracing' },
  { from: 'workshop.observability.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.providers.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.providers.server', to: 'monitoring.tracing' },
  { from: 'workshop.notifications.server', to: 'workshop.observability' },
  { from: 'workshop.notifications.server', to: 'workshop.observability.server' },
  { from: 'workshop.publication.workflow', to: 'monitoring.tracing' },
  { from: 'workshop.database.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.identity.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.registry.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.authoring.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.validation.server', to: 'monitoring.failure-phase' },
  { from: 'workshop.browser-json', to: 'monitoring.failure-phase' },
  { from: 'platform.redis.server', to: 'monitoring.failure-phase' },
  { from: 'wiki.monitoring.server', to: 'monitoring.failure-phase' },
  { from: 'wiki.notifications.server', to: 'monitoring.failure-phase' },
  { from: 'wiki.notifications.actors', to: 'monitoring.failure-phase' },
  { from: 'platform.providers.server', to: 'monitoring.failure-phase' },
  { from: 'catalog.applause.server', to: 'monitoring.failure-phase' },
  { from: 'catalog.applause.server', to: 'monitoring.tracing' },
  { from: 'monitoring.server', to: 'schema.runtime-environment' },
  { from: 'workshop.observability', to: 'monitoring.sentry' },
  { from: 'workshop.observability.client', to: 'monitoring.sentry' },
  { from: 'scripts.workshop.tavern', to: 'monitoring.sentry' },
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
]

const termsUiAllowedEdges = [
  { from: 'catalog.character-detail.ui', to: 'catalog.terms.ui' },
  { from: 'catalog.modal.ui', to: 'catalog.terms.ui' },
  { from: 'catalog.terms.ui', to: 'catalog.terms.popover.markdown' },
  { from: 'catalog.terms.ui', to: 'shared.ui' },
]

const wikiCatalogClientDataAllowedEdges = [
  { from: 'catalog.client-data.domain', to: 'catalog.versioning' },
  { from: 'catalog.client-data.domain', to: 'catalog.character.domain' },
  { from: 'catalog.client-data.domain', to: 'catalog.lore.domain' },
  { from: 'catalog.client-data.domain', to: 'catalog.modal.asset' },
  { from: 'catalog.client-data.client', to: 'catalog.client-data.domain' },
  { from: 'catalog.client-data.client', to: 'catalog.versioning' },
  { from: 'catalog.client-data.server', to: 'catalog.client-data.domain' },
  { from: 'catalog.client-data.server', to: 'catalog.character.domain' },
  { from: 'catalog.client-data.server', to: 'catalog.character.routes' },
  { from: 'catalog.client-data.server', to: 'catalog.character.query' },
  { from: 'catalog.client-data.server', to: 'catalog.data.server' },
  { from: 'catalog.client-data.server', to: 'catalog.images.server' },
  { from: 'catalog.client-data.server', to: 'catalog.versioning' },
  { from: 'catalog.client-data.server', to: 'platform.assets' },
  { from: 'catalog.modal.server', to: 'catalog.client-data.domain' },
  { from: 'catalog.modal.server', to: 'catalog.client-data.server' },
  { from: 'catalog.modal.ui', to: 'catalog.client-data.client' },
  { from: 'catalog.modal.ui', to: 'catalog.client-data.domain' },
  { from: 'catalog.gallery.contracts', to: 'catalog.versioning' },
  { from: 'catalog.lore.client', to: 'catalog.versioning' },
  { from: 'catalog.search.client', to: 'catalog.search' },
  { from: 'catalog.search.client', to: 'catalog.versioning' },
  { from: 'catalog.search.client', to: 'catalog-data.search-metadata' },
  { from: 'catalog.search.client', to: 'search.orama' },
  { from: 'catalog.search.client', to: 'search.provider' },
  { from: 'catalog.search.client', to: 'search.ranking' },
  { from: 'catalog.search.client', to: 'search.substring' },
  { from: 'catalog.search.server', to: 'catalog.search' },
  { from: 'catalog.search.server', to: 'catalog.versioning' },
  { from: 'catalog.search.server', to: 'catalog-data.search-metadata' },
  { from: 'catalog.search.server', to: 'platform.providers.server' },
  { from: 'catalog.gallery.client', to: 'catalog.search.client' },
  { from: 'catalog.gallery.client', to: 'catalog.search.core' },
  { from: 'catalog.lore.client', to: 'catalog.search.client' },
  { from: 'catalog.lore.client', to: 'catalog.search.core' },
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
  { from: 'catalog.fortune.ui', to: 'catalog.search.core' },
  { from: 'catalog.fortune.ui', to: 'search.query' },
]

const catalogDataAllowedEdges = [
  { from: 'catalog.search', to: 'catalog.versioning' },
  { from: 'catalog.search', to: 'search.provider' },
  { from: 'catalog.search', to: 'search.ranking' },
  { from: 'catalog.search', to: 'search.query' },
  { from: 'catalog.search', to: 'search.substring' },
  { from: 'catalog.data.server', to: 'catalog-data.artifacts' },
  { from: 'catalog.data.server', to: 'catalog-data.search-metadata' },
  { from: 'catalog.data.server', to: 'catalog.search' },
  { from: 'catalog.data.server', to: 'catalog-data.term-summaries.contract' },
  { from: 'catalog-data.artifacts', to: 'catalog.versioning' },
  { from: 'catalog-data.artifacts', to: 'catalog.character.domain' },
  { from: 'catalog-data.artifacts', to: 'catalog.lore.domain' },
  { from: 'catalog-data.artifacts', to: 'catalog.images' },
  { from: 'catalog-data.search-metadata', to: 'catalog.versioning' },
  { from: 'workshop.assets.server', to: 'catalog-data.image-normalizer' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.artifacts' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.paths' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.term-summaries.contract' },
  { from: 'catalog-data.term-summaries', to: 'catalog-data.term-summaries.prompt' },
  { from: 'catalog-data.term-summaries', to: 'catalog.versioning' },
  { from: 'catalog-data.term-summaries', to: 'catalog.character.domain' },
  { from: 'catalog-data.term-summaries', to: 'catalog.lore.domain' },
  { from: 'catalog-data.term-summaries', to: 'catalog.terms.index' },
  { from: 'catalog-data.term-summaries.contract', to: 'catalog.versioning' },
  { from: 'catalog-data.term-summaries.contract', to: 'schema.versioned-envelope' },
  { from: 'catalog-data.workshop-card-manifests', to: 'catalog.versioning' },
  {
    from: 'catalog-data.workshop-card-manifests',
    to: 'catalog.modal.embed.protocol',
  },
  {
    from: 'catalog-data.workshop-character-pools',
    to: 'catalog.modal.embed.protocol',
  },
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
  { from: 'workshop.access.server', to: 'workshop.observability.server' },
  { from: 'workshop.access.ui', to: 'workshop.shell.static-ui' },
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
  { from: 'workshop.review.server', to: 'workshop.content-diff.domain' },
  { from: 'workshop.review.server', to: 'workshop.content-diff.server' },
  { from: 'workshop.review.server', to: 'workshop.blob' },
  { from: 'workshop.review.server', to: 'workshop.blob.server' },
  { from: 'workshop.review.server', to: 'workshop.content.domain' },
  { from: 'workshop.review.server', to: 'workshop.database.contract' },
  { from: 'workshop.review.server', to: 'workshop.database.schema' },
  { from: 'workshop.review.server', to: 'workshop.database.server' },
  { from: 'workshop.review.server', to: 'workshop.identity.domain' },
  { from: 'workshop.review.server', to: 'workshop.identity.server' },
  { from: 'workshop.review.server', to: 'workshop.publication.domain' },
  { from: 'workshop.review.server', to: 'workshop.publication.server' },
  { from: 'workshop.review.server', to: 'workshop.mutation-outcome' },
  { from: 'workshop.review.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.review.server', to: 'workshop.review.domain' },
  { from: 'workshop.review.server', to: 'workshop.validation.domain' },
  { from: 'workshop.review.server', to: 'workshop.validation.server' },
  { from: 'workshop.validation.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.validation.domain', to: 'workshop.content.domain' },
  { from: 'workshop.validation.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.validation.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.validation.server', to: 'workshop.assets.domain' },
  { from: 'workshop.validation.server', to: 'workshop.assets.server' },
  { from: 'workshop.validation.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.validation.server', to: 'workshop.content.domain' },
  { from: 'workshop.validation.server', to: 'workshop.content.server' },
  {
    from: 'workshop.validation.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.validation.server', to: 'workshop.database.contract' },
  { from: 'workshop.validation.server', to: 'workshop.database.schema' },
  { from: 'workshop.validation.server', to: 'workshop.database.server' },
  { from: 'workshop.validation.server', to: 'workshop.providers.server' },
  { from: 'workshop.validation.server', to: 'workshop.identity.domain' },
  { from: 'workshop.validation.server', to: 'workshop.identity.server' },
  { from: 'workshop.validation.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.validation.server', to: 'workshop.validation.domain' },
  { from: 'workshop.validation.server', to: 'workshop.workflow-dispatch' },
  { from: 'workshop.validation.workflow', to: 'workshop.validation.domain' },
  { from: 'workshop.validation.workflow', to: 'workshop.validation.server' },
  { from: 'workshop.assets.domain', to: 'workshop.content.domain' },
  { from: 'workshop.assets.domain', to: 'catalog.modal.embed.protocol' },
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
  { from: 'workshop.assets.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.authoring.domain', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.content-diff.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.domain', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.authoring.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.identity.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.publication.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.review.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.authoring.domain', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.authoring.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.assets.server' },
  { from: 'workshop.authoring.server', to: 'workshop.browser-json' },
  { from: 'workshop.authoring.server', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.content-diff.server' },
  { from: 'workshop.authoring.server', to: 'workshop.content.server' },
  { from: 'workshop.authoring.server', to: 'workshop.identity.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.identity.server' },
  { from: 'workshop.authoring.server', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.database.contract' },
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
  { from: 'workshop.authoring.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.cleanup.server', to: 'workshop.cleanup.domain' },
  { from: 'workshop.cleanup.server', to: 'workshop.database.schema' },
  { from: 'workshop.cleanup.server', to: 'workshop.database.server' },
  { from: 'workshop.cleanup.server', to: 'workshop.observability.server' },
  { from: 'workshop.cleanup.server', to: 'workshop.providers.server' },
  { from: 'workshop.content-diff.server', to: 'workshop.database.schema' },
  { from: 'workshop.content-diff.domain', to: 'workshop.content.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.content-diff.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.content.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.identity.server' },
  { from: 'workshop.content-diff.server', to: 'workshop.publication.domain' },
  { from: 'workshop.content-diff.server', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.ui', to: 'ui.badge' },
  { from: 'workshop.authoring.ui', to: 'ui.button' },
  { from: 'workshop.authoring.ui', to: 'ui.checkbox' },
  { from: 'workshop.authoring.ui', to: 'ui.cn' },
  { from: 'workshop.authoring.ui', to: 'ui.field' },
  { from: 'workshop.authoring.ui', to: 'ui.feedback' },
  { from: 'workshop.authoring.ui', to: 'ui.grid-reflow' },
  { from: 'workshop.authoring.ui', to: 'ui.input' },
  { from: 'workshop.authoring.ui', to: 'ui.input-group' },
  { from: 'workshop.authoring.ui', to: 'ui.live-grid-reflow' },
  { from: 'workshop.authoring.ui', to: 'ui.markdown' },
  { from: 'workshop.authoring.ui', to: 'ui.mobile-shell' },
  { from: 'workshop.authoring.ui', to: 'ui.native-select' },
  { from: 'workshop.authoring.ui', to: 'ui.select' },
  { from: 'workshop.authoring.ui', to: 'ui.separator' },
  { from: 'workshop.authoring.ui', to: 'ui.textarea' },
  { from: 'workshop.authoring.ui', to: 'ui.toast' },
  { from: 'workshop.authoring.ui', to: 'ui.window-virtualizer' },
  {
    from: 'workshop.authoring.ui',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.authoring.ui', to: 'catalog.agent-knowledge' },
  { from: 'workshop.authoring.ui', to: 'webmcp.registration' },
  { from: 'workshop.authoring.ui', to: 'workshop.assets.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.authoring.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.client-data' },
  { from: 'workshop.authoring.ui', to: 'workshop.content.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.registry.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.review.ui.client' },
  { from: 'workshop.authoring.ui', to: 'workshop.session-history' },
  { from: 'workshop.authoring.ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.shell.ui' },
  { from: 'workshop.authoring.ui', to: 'workshop.validation.domain' },
  { from: 'workshop.authoring.ui', to: 'workshop.image.client' },
  { from: 'workshop.authoring.ui', to: 'workshop.image.components' },
  { from: 'workshop.blob', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.blob.server', to: 'workshop.blob' },
  { from: 'workshop.content.server', to: 'workshop.content.domain' },
  {
    from: 'workshop.content.domain',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.content.domain', to: 'catalog.images' },
  { from: 'workshop.content.server', to: 'workshop.database.schema' },
  { from: 'workshop.content.server', to: 'workshop.database.server' },
  { from: 'workshop.dymod.domain', to: 'workshop.content.domain' },
  {
    from: 'workshop.dymod.domain',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.dymod.server', to: 'workshop.assets.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.content.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.content.server' },
  { from: 'workshop.dymod.server', to: 'workshop.dymod.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.dymod.server', to: 'workshop.validation.domain' },
  { from: 'workshop.database.contract', to: 'workshop.database.schema' },
  { from: 'workshop.database.schema', to: 'workshop.maintenance' },
  { from: 'workshop.database.server', to: 'workshop.database.contract' },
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
  { from: 'workshop.local-preview.client', to: 'workshop.observability' },
  { from: 'workshop.local-preview.client', to: 'workshop.observability.client' },
  { from: 'workshop.local-preview.client', to: 'workshop.registry.client' },
  { from: 'workshop.local-preview.client', to: 'workshop.registry.domain' },
  { from: 'workshop.local-preview.client', to: 'workshop.shell.ui' },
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
  { from: 'workshop.local-preview.worker', to: 'workshop.observability' },
  {
    from: 'workshop.local-preview.view-model',
    to: 'workshop.local-preview.domain',
  },
  { from: 'workshop.local-preview.session', to: 'workshop.local-preview.client' },
  { from: 'workshop.local-preview.session', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.local-preview.session', to: 'ui.theme' },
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
  { from: 'workshop.local-preview.components', to: 'workshop.shell.ui' },
  { from: 'workshop.local-preview.components', to: 'ui.badge' },
  { from: 'workshop.local-preview.components', to: 'ui.button' },
  { from: 'workshop.local-preview.components', to: 'ui.cn' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.components' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.client' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.session' },
  { from: 'workshop.local-preview.panel', to: 'workshop.local-preview.view-model' },
  { from: 'workshop.local-preview.panel', to: 'workshop.observability.client' },
  { from: 'workshop.local-preview.panel', to: 'ui.badge' },
  { from: 'workshop.local-preview.panel', to: 'ui.button' },
  { from: 'workshop.local-preview.panel', to: 'ui.grid-reflow' },
  { from: 'workshop.local-preview.panel', to: 'ui.mobile-shell' },
  { from: 'workshop.local-preview.panel', to: 'ui.toast' },
  { from: 'workshop.local-preview.panel', to: 'workshop.shell.ui' },
  { from: 'workshop.administration.routes', to: 'workshop.content.domain' },
  { from: 'workshop.administration.routes', to: 'workshop.administration.domain' },
  { from: 'workshop.administration.routes', to: 'workshop.moderation.domain' },
  { from: 'workshop.administration.ui', to: 'ui.badge' },
  { from: 'workshop.administration.ui', to: 'ui.mobile-shell' },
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
  { from: 'workshop.administration.server', to: 'workshop.assets.server' },
  { from: 'workshop.administration.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.administration.server', to: 'workshop.database.schema' },
  { from: 'workshop.administration.server', to: 'workshop.database.server' },
  { from: 'workshop.administration.server', to: 'workshop.identity.domain' },
  { from: 'workshop.administration.server', to: 'workshop.identity.server' },
  { from: 'workshop.administration.server', to: 'workshop.publication.domain' },
  { from: 'workshop.administration.server', to: 'workshop.publication.server' },
  { from: 'workshop.administration.server', to: 'workshop.runtime-environment' },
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
  {
    from: 'workshop.publication.domain',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.publication.domain', to: 'workshop.content.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.blob.url-policy' },
  { from: 'workshop.publication.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.publication.domain', to: 'workshop.validation.domain' },
  { from: 'workshop.publication.server', to: 'shared-auth.session-config' },
  { from: 'workshop.publication.server', to: 'workshop.assets.domain' },
  { from: 'workshop.publication.server', to: 'workshop.assets.server' },
  { from: 'workshop.publication.server', to: 'workshop.blob' },
  { from: 'workshop.publication.server', to: 'workshop.blob.server' },
  { from: 'workshop.publication.server', to: 'workshop.content.domain' },
  { from: 'workshop.publication.server', to: 'workshop.database.schema' },
  { from: 'workshop.publication.server', to: 'workshop.database.server' },
  { from: 'workshop.publication.server', to: 'workshop.dymod.domain' },
  { from: 'workshop.publication.server', to: 'workshop.dymod.server' },
  { from: 'workshop.publication.server', to: 'workshop.identity.domain' },
  { from: 'workshop.publication.server', to: 'workshop.identity.server' },
  { from: 'workshop.publication.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.publication.server', to: 'workshop.mutation-outcome' },
  { from: 'workshop.publication.server', to: 'workshop.publication.domain' },
  { from: 'workshop.publication.server', to: 'workshop.observability' },
  { from: 'workshop.publication.server', to: 'workshop.registry.server' },
  { from: 'workshop.publication.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.publication.server', to: 'workshop.validation.domain' },
  { from: 'workshop.publication.server', to: 'workshop.validation.server' },
  {
    from: 'workshop.publication.server',
    to: 'workshop.workflow-dispatch.policy',
  },
  { from: 'workshop.publication.workflow', to: 'workshop.publication.domain' },
  { from: 'workshop.publication.workflow', to: 'workshop.publication.server' },
  { from: 'workshop.registry.domain', to: 'workshop.content.domain' },
  { from: 'workshop.registry.domain', to: 'shared-auth.contracts' },
  {
    from: 'workshop.registry.domain',
    to: 'catalog.modal.embed.protocol',
  },
  { from: 'workshop.registry.domain', to: 'catalog.modal.asset' },
  { from: 'workshop.registry.domain', to: 'workshop.assets.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.dymod.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.publication.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.resolution.domain' },
  { from: 'workshop.registry.domain', to: 'workshop.maintenance' },
  {
    from: 'workshop.registry.domain',
    to: 'catalog-data.workshop-card-manifests',
  },
  {
    from: 'workshop.registry.server',
    to: 'catalog-data.workshop-card-manifests',
  },
  { from: 'workshop.registry.client', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.registry.client', to: 'workshop.browser-timers' },
  { from: 'workshop.registry.client', to: 'workshop.dymod.domain' },
  { from: 'workshop.registry.client', to: 'workshop.registry.domain' },
  { from: 'workshop.authoring.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.content-diff.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.review.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.registry.server', to: 'workshop.canonical-hash' },
  { from: 'workshop.canonical-hash', to: 'schema.canonical-json' },
  { from: 'workshop.registry.server', to: 'workshop.blob' },
  { from: 'workshop.registry.server', to: 'workshop.blob.server' },
  { from: 'workshop.registry.server', to: 'catalog.applause.protocol' },
  { from: 'workshop.registry.server', to: 'catalog.modal.embed.protocol' },
  { from: 'workshop.registry.server', to: 'catalog.modal.asset' },
  { from: 'workshop.registry.server', to: 'shared-auth.dpop-consumer-server' },
  { from: 'workshop.registry.server', to: 'shared-auth.principal-server' },
  { from: 'workshop.registry.server', to: 'shared-auth.session-config' },
  { from: 'workshop.registry.server', to: 'shared-auth.session-server' },
  { from: 'workshop.registry.server', to: 'workshop.browser-json' },
  { from: 'workshop.registry.server', to: 'workshop.content.domain' },
  { from: 'workshop.registry.server', to: 'workshop.database.schema' },
  { from: 'workshop.registry.server', to: 'workshop.database.server' },
  { from: 'workshop.registry.server', to: 'workshop.dymod.domain' },
  { from: 'workshop.registry.server', to: 'workshop.dymod.server' },
  { from: 'workshop.registry.server', to: 'workshop.identity.server' },
  { from: 'workshop.registry.server', to: 'workshop.publication.domain' },
  { from: 'workshop.registry.server', to: 'workshop.publication.server' },
  { from: 'workshop.registry.server', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.server', to: 'workshop.observability.server' },
  { from: 'workshop.registry.server', to: 'workshop.validation.domain' },
  { from: 'workshop.registry.server', to: 'workshop.resolution.domain' },
  { from: 'workshop.registry.ui', to: 'workshop.content.domain' },
  { from: 'workshop.registry.ui', to: 'workshop.registry.domain' },
  { from: 'workshop.registry.ui', to: 'ui.markdown' },
  { from: 'workshop.registry.ui', to: 'workshop.registry.ui.client' },
  { from: 'workshop.registry.ui', to: 'workshop.shell.static-ui' },
  {
    from: 'workshop.registry.ui.client',
    to: 'catalog.modal.embed.protocol',
  },
  {
    from: 'workshop.registry.ui.client',
    to: 'catalog.embed.ui.modal-bridge',
  },
  { from: 'workshop.registry.ui.client', to: 'catalog.modal.asset' },
  { from: 'workshop.registry.ui.client', to: 'catalog.modal.entry' },
  { from: 'workshop.registry.ui.client', to: 'catalog.modal.frame' },
  { from: 'workshop.registry.ui.client', to: 'catalog.modal.media' },
  { from: 'workshop.registry.ui.client', to: 'catalog.modal.portrait-controls' },
  { from: 'workshop.registry.ui.client', to: 'ui.badge' },
  { from: 'workshop.registry.ui.client', to: 'ui.dialog' },
  { from: 'workshop.registry.ui.client', to: 'ui.button' },
  { from: 'workshop.registry.ui.client', to: 'ui.mobile-shell' },
  { from: 'workshop.registry.ui.client', to: 'ui.window-virtualizer' },
  { from: 'workshop.registry.ui.client', to: 'workshop.client-data' },
  { from: 'workshop.registry.ui.client', to: 'workshop.content.domain' },
  { from: 'workshop.registry.ui.client', to: 'workshop.session-history' },
  { from: 'workshop.registry.ui.client', to: 'workshop.shell.ui' },
  { from: 'workshop.registry.ui.client', to: 'shared-auth.contracts' },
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
  { from: 'workshop.review.ui', to: 'workshop.shell.ui' },
  { from: 'workshop.review.ui', to: 'workshop.validation.domain' },
  { from: 'workshop.review.ui', to: 'ui.mobile-shell' },
  { from: 'workshop.review.ui', to: 'workshop.registry.ui' },
  { from: 'workshop.review.ui', to: 'workshop.registry.ui.client' },
  { from: 'workshop.review.ui', to: 'catalog.modal.entry' },
  { from: 'workshop.review.ui', to: 'catalog.modal.portrait-controls' },
  { from: 'workshop.review.ui', to: 'workshop.administration.ui' },
  { from: 'workshop.review.ui', to: 'workshop.review.ui.routes' },
  { from: 'workshop.review.ui.data', to: 'workshop.registry.ui' },
  { from: 'workshop.review.ui.data', to: 'workshop.registry.ui.client' },
  { from: 'workshop.review.ui.data', to: 'workshop.client-data' },
  { from: 'workshop.review.ui.data', to: 'ui.button' },
  { from: 'workshop.review.ui.data', to: 'workshop.publication.domain' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.domain' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.ui' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.ui.client' },
  { from: 'workshop.review.ui.data', to: 'workshop.review.ui.routes' },
  { from: 'workshop.review.ui.data', to: 'workshop.shell.ui' },
  { from: 'workshop.review.ui.data', to: 'workshop.shell.static-ui' },
  { from: 'workshop.review.ui.routes', to: 'workshop.publication.domain' },
  { from: 'workshop.review.ui.routes', to: 'workshop.review.domain' },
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
  { from: 'workshop.review.ui.client', to: 'workshop.registry.ui' },
  { from: 'workshop.review.ui.client', to: 'workshop.registry.ui.client' },
  { from: 'workshop.review.ui.client', to: 'catalog.modal.entry' },
  { from: 'workshop.review.ui.client', to: 'catalog.modal.frame' },
  { from: 'workshop.review.ui.client', to: 'catalog.modal.portrait-controls' },
  { from: 'workshop.shell.ui', to: 'shared-auth.contracts' },
  { from: 'workshop.shell.ui', to: 'shared-auth.browser' },
  { from: 'workshop.shell.ui', to: 'ui.account-settings-dialog' },
  { from: 'workshop.shell.ui', to: 'ui.badge' },
  { from: 'workshop.shell.ui', to: 'ui.button' },
  { from: 'workshop.shell.ui', to: 'ui.feedback' },
  { from: 'workshop.local-preview.session', to: 'ui.feedback' },
  { from: 'workshop.local-preview.session', to: 'ui.popover' },
  { from: 'workshop.local-preview.session', to: 'ui.toast' },
  { from: 'workshop.local-preview.components', to: 'workshop.providers.client' },
  { from: 'workshop.registry.session', to: 'ui.feedback' },
  { from: 'workshop.registry.session', to: 'ui.toast' },
  { from: 'workshop.shell.ui', to: 'ui.cn' },
  { from: 'workshop.shell.ui', to: 'ui.dialog' },
  { from: 'workshop.shell.ui', to: 'ui.drawer' },
  { from: 'workshop.shell.ui', to: 'ui.intent-prefetch-link' },
  { from: 'workshop.shell.ui', to: 'ui.legal-consent' },
  { from: 'workshop.shell.ui', to: 'ui.mobile-shell' },
  { from: 'workshop.shell.ui', to: 'ui.popover' },
  { from: 'workshop.shell.ui', to: 'ui.sheet' },
  { from: 'workshop.shell.ui', to: 'ui.theme' },
  { from: 'workshop.shell.ui', to: 'workshop.client-data' },
  { from: 'workshop.shell.ui', to: 'workshop.shell.static-ui' },
  { from: 'workshop.validation.server', to: 'workshop.resolution.server' },
]

const workshopProviderAllowedEdges: AllowedEntryEdge[] = [
  {
    from: 'workshop.cloudflare-queue-api',
    to: 'workshop.observability',
  },
  {
    from: 'workshop.observability.client',
    to: 'workshop.observability',
  },
  {
    from: 'workshop.observability.server',
    to: 'workshop.observability',
  },
  {
    from: 'workshop.publication.workflow',
    to: 'workshop.observability',
  },
  {
    from: 'workshop.publication.workflow',
    to: 'workshop.observability.server',
  },
  { from: 'workshop.shell.ui', to: 'workshop.observability' },
  { from: 'workshop.authoring.server', to: 'workshop.observability' },
  { from: 'workshop.authoring.server', to: 'workshop.observability.server' },
  { from: 'workshop.authoring.ui', to: 'workshop.observability' },
  { from: 'workshop.client-data', to: 'workshop.observability' },
  { from: 'workshop.local-preview.client', to: 'workshop.client-data' },
  { from: 'workshop.local-preview.session', to: 'workshop.local-preview.domain' },
  { from: 'workshop.local-preview.session', to: 'workshop.observability' },
  { from: 'workshop.registry.client', to: 'workshop.observability' },
  {
    from: 'workshop.shell.ui',
    to: 'workshop.observability.client',
  },
  {
    from: 'workshop.validation.workflow',
    to: 'workshop.observability',
  },
  {
    from: 'workshop.validation.workflow',
    to: 'workshop.observability.server',
  },
  { from: 'workshop.access.server', to: 'workshop.providers.server' },
  { from: 'workshop.assets.server', to: 'workshop.providers.server' },
  { from: 'workshop.authoring.server', to: 'workshop.blob' },
  { from: 'workshop.authoring.ui', to: 'workshop.providers.client' },
  { from: 'workshop.blob', to: 'workshop.blob.url-policy' },
  { from: 'workshop.blob.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.database.server', to: 'workshop.providers.server' },
  { from: 'workshop.identity.server', to: 'workshop.observability.server' },
  { from: 'workshop.validation.server', to: 'workshop.observability.server' },
  {
    from: 'workshop.database.schema',
    to: 'workshop.workflow-dispatch.policy',
  },
  { from: 'workshop.dymod.server', to: 'workshop.providers.server' },
  { from: 'workshop.image.client', to: 'ui.image' },
  { from: 'workshop.image.client', to: 'workshop.providers.client' },
  { from: 'workshop.image.components', to: 'ui.image-components' },
  { from: 'workshop.image.components', to: 'workshop.image.client' },
  { from: 'workshop.registry.ui.client', to: 'workshop.image.client' },
  { from: 'workshop.dymod.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.monitoring.server', to: 'workshop.providers.server' },
  {
    from: 'workshop.local-preview.session',
    to: 'workshop.observability.client',
  },
  { from: 'workshop.local-preview.session', to: 'workshop.providers.client' },
  {
    from: 'workshop.providers.client',
    to: 'workshop.local-preview.resolver-wasm',
  },
  { from: 'workshop.providers.client', to: 'workshop.local-preview.worker' },
  { from: 'workshop.providers.client', to: 'ui.image-client' },
  { from: 'workshop.providers.client', to: 'ui.image-next' },
  { from: 'workshop.providers.server', to: 'workshop.access.server' },
  { from: 'workshop.providers.server', to: 'workshop.assets.domain' },
  { from: 'workshop.providers.server', to: 'workshop.assets.server' },
  { from: 'workshop.providers.server', to: 'workshop.cleanup.domain' },
  {
    from: 'workshop.providers.server',
    to: 'workshop.cloudflare-queue-api',
  },
  { from: 'workshop.providers.server', to: 'workshop.blob.server' },
  { from: 'workshop.providers.server', to: 'workshop.database.contract' },
  { from: 'workshop.providers.server', to: 'workshop.database.schema' },
  { from: 'workshop.providers.server', to: 'workshop.maintenance' },
  { from: 'workshop.providers.server', to: 'workshop.observability' },
  {
    from: 'workshop.providers.server',
    to: 'workshop.observability.server',
  },
  { from: 'workshop.providers.server', to: 'workshop.publication.domain' },
  { from: 'workshop.providers.server', to: 'workshop.publication.server' },
  { from: 'workshop.providers.server', to: 'workshop.publication.workflow' },
  { from: 'workshop.providers.server', to: 'workshop.registry.domain' },
  {
    from: 'workshop.providers.server',
    to: 'workshop.registry-metadata-queue.topology',
  },
  { from: 'workshop.providers.server', to: 'workshop.registry.server' },
  { from: 'workshop.providers.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.providers.server', to: 'workshop.validation.domain' },
  { from: 'workshop.providers.server', to: 'workshop.validation.server' },
  { from: 'workshop.providers.server', to: 'workshop.validation.workflow' },
  { from: 'workshop.providers.server', to: 'workshop.workflow-dispatch' },
  { from: 'workshop.publication.server', to: 'workshop.workflow-dispatch' },
  { from: 'workshop.publication.server', to: 'workshop.providers.server' },
  { from: 'workshop.publication.server', to: 'workshop.runtime-environment' },
  { from: 'workshop.publication.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.registry.server', to: 'workshop.cleanup.server' },
  { from: 'workshop.registry.server', to: 'workshop.providers.server' },
  { from: 'workshop.review.server', to: 'workshop.providers.server' },
  { from: 'workshop.review.server', to: 'workshop.workflow-dispatch' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.canonical-hash' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.providers.server' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.database.contract' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.database.schema' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.database.server' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.maintenance' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.publication.domain' },
  { from: 'workshop.workflow-dispatch', to: 'workshop.validation.domain' },
  {
    from: 'workshop.workflow-dispatch',
    to: 'workshop.workflow-dispatch.policy',
  },
]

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
  { from: 'catalog.images.server', to: 'catalog.images' },
  { from: 'catalog.images.server', to: 'platform.assets' },
  { from: 'catalog.images.server', to: 'platform.providers.server' },
  { from: 'catalog.publishing.server', to: 'platform.providers.server' },
  { from: 'catalog.publishing.server', to: 'platform.fonts' },
  { from: 'platform.http.server', to: 'platform.providers.server' },
  { from: 'platform.fonts', to: 'platform.assets' },
  { from: 'platform.image.client', to: 'platform.image' },
  { from: 'platform.image.client', to: 'platform.providers.client' },
  { from: 'platform.providers.client', to: 'platform.image' },
  { from: 'platform.providers.server', to: 'catalog.applause.server' },
  { from: 'platform.providers.server', to: 'catalog.client-data.domain' },
  { from: 'platform.providers.server', to: 'catalog.data.server' },
  { from: 'platform.providers.server', to: 'catalog.search' },
  { from: 'platform.providers.server', to: 'catalog.versioning' },
  { from: 'platform.providers.server', to: 'catalog-data.search-metadata' },
  { from: 'platform.providers.server', to: 'platform.assets' },
  { from: 'platform.providers.server', to: 'platform.fonts' },
  { from: 'platform.providers.server', to: 'platform.http' },
  { from: 'platform.providers.server', to: 'platform.image' },
]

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
]

const agentKnowledgeAllowedEdges: AllowedEntryEdge[] = [
  { from: 'catalog.agent-knowledge.server', to: 'catalog-data.search-metadata' },
  { from: 'catalog.agent-knowledge', to: 'catalog.character.domain' },
  { from: 'catalog.agent-knowledge', to: 'catalog.character.routes' },
  { from: 'catalog.agent-knowledge', to: 'catalog.lore.domain' },
  { from: 'catalog.agent-knowledge', to: 'catalog.lore.routes' },
  { from: 'catalog.agent-knowledge', to: 'catalog.versioning' },
  { from: 'catalog.agent-knowledge', to: 'schema.versioned-envelope' },
  {
    from: 'catalog.agent-knowledge.client',
    to: 'catalog.agent-knowledge',
  },
  {
    from: 'catalog.agent-knowledge.client',
    to: 'webmcp.registration',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.agent-knowledge',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.character.query',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.character.routes',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.gallery.contracts',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.lore.query',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.lore.routes',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.publishing.config',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.search.core',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.search.server',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'catalog.versioning',
  },
  {
    from: 'catalog.agent-knowledge.server',
    to: 'search.ranking',
  },
  { from: 'catalog.search.client', to: 'catalog.search.core' },
  { from: 'catalog.search.core', to: 'catalog.search' },
  { from: 'catalog.search.core', to: 'catalog.versioning' },
  { from: 'catalog.search.core', to: 'search.orama' },
  { from: 'catalog.search.core', to: 'search.provider' },
  { from: 'catalog.search.core', to: 'search.ranking' },
  { from: 'catalog.search.core', to: 'search.substring' },
  { from: 'catalog.search.server', to: 'catalog.search.core' },
]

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
  { from: 'scripts.workshop.tavern', to: 'catalog.images' },
  { from: 'scripts.workshop.tavern', to: 'catalog.applause.domain' },
  {
    from: 'scripts.workshop.tavern',
    to: 'catalog-data.workshop-character-pools',
  },
  { from: 'scripts.workshop.tavern', to: 'platform.embed' },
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
];

// Schema membership follows the same explicit-enrollment rule as UI; do not
// replace these IDs with every registered source or a target-name prefix.
const schemaEntryFamilySourceIds = [
  ...uiEntryFamilySourceIds,
  'search.provider',
  'search.ranking',
  'search.query',
  'search.query-pinyin',
  'search.orama',
  'search.substring',
  'shared-auth.browser',
  'shared-auth.contracts',
  'shared-auth.session-config',
  'shared-auth.session-server',
  'shared-auth.dpop-consumer-server',
  'shared-auth.principal-server',
  'workshop.local-preview.resolver-wasm',
  'workshop.access.server',
  'workshop.access.ui',
  'workshop.assets.domain',
  'workshop.assets.server',
  'workshop.authoring.domain',
  'workshop.authoring.server',
  'workshop.authoring.ui',
  'workshop.authoring.styles',
  'workshop.client-data',
  'workshop.content.domain',
  'workshop.content.server',
  'workshop.content-diff.domain',
  'workshop.content-diff.server',
  'workshop.cleanup.domain',
  'workshop.cleanup.server',
  'workshop.dymod.domain',
  'workshop.dymod.server',
  'workshop.identity.domain',
  'workshop.administration.domain',
  'workshop.administration.server',
  'workshop.administration.routes',
  'workshop.administration.ui',
  'workshop.identity.server',
  'workshop.local-preview.domain',
  'workshop.local-preview.worker',
  'workshop.local-preview.client',
  'workshop.local-preview.view-model',
  'workshop.local-preview.components',
  'workshop.local-preview.session',
  'workshop.local-preview.panel',
  'workshop.moderation.domain',
  'workshop.moderation.server',
  'workshop.publication.domain',
  'workshop.publication.server',
  'workshop.publication.workflow',
  'workshop.registry.domain',
  'workshop.registry.client',
  'workshop.registry.server',
  'workshop.registry.ui',
  'workshop.registry.ui.client',
  'workshop.registry.session',
  'workshop.resolution.domain',
  'workshop.resolution.server',
  'workshop.review.domain',
  'workshop.review.server',
  'workshop.review.ui',
  'workshop.review.ui.data',
  'workshop.review.ui.client',
  'workshop.review.ui.routes',
  'workshop.shell.static-ui',
  'workshop.shell.ui',
  'workshop.validation.domain',
  'workshop.validation.server',
  'workshop.validation.workflow',
  'workshop.blob',
  'workshop.blob.url-policy',
  'workshop.blob.server',
  'workshop.image.client',
  'workshop.image.components',
  'workshop.observability',
  'workshop.observability.client',
  'workshop.observability.server',
  'workshop.workflow-dispatch',
  'workshop.workflow-dispatch.policy',
  'workshop.providers.server',
  'workshop.providers.client',
  'workshop.database.contract',
  'workshop.database.schema',
  'workshop.database.server',
  'workshop.runtime-environment',
  'workshop.browser-json',
  'workshop.browser-timers',
  'workshop.session-history',
  'workshop.maintenance',
  'shared.testing',
  'shared.styles',
  'catalog.changelog.internal',
  'catalog.publishing.assets',
  'generated.catalog',
  'catalog.applause.server.redis.scripts',
  'generated.public',
  'catalog-data.workshop-card-manifest-build',
  'catalog-data.workshop-card-manifests-definition',
] as const;

const schemaEntryFamilyTargetIds = [
  'schema.canonical-json',
  'schema.platform-provider',
  'schema.runtime-environment',
  'schema.text',
  'schema.versioned-envelope',
] as const;

const allowedEntryFamilies: AllowedEntryFamily[] = [
  {
    id: 'i18n-core-entry-family',
    sourceIds: [
      'auth.discord-oauth.server',
      'auth.ui',
      'catalog-data.term-summaries.prompt',
      'catalog.applause.client',
      'catalog.applause.ui',
      'catalog.changelog.ui',
      'catalog.character-detail.ui',
      'catalog.character.ui',
      'platform.embed',
      'catalog.fortune.ui',
      'catalog.gallery.client',
      'catalog.gallery.ui',
      'catalog.lore.ui',
      'catalog.modal.client',
      'catalog.modal.embed.client',
      'catalog.modal.loading',
      'catalog.modal.messages',
      'catalog.modal.portrait-controls',
      'catalog.modal.ui',
      'catalog.opening.contracts',
      'catalog.preferences.client',
      'catalog.preferences.ui',
      'catalog.sharing.ui',
      'catalog.terms.popover',
      'catalog.terms.popover.markdown',
      'check-ip.badge.server',
      'i18n.browser',
      'i18n.internal',
      'i18n.react',
      'i18n.middleware',
      'i18n.routing',
      'scripts.character-creator',
      'shared-auth.browser',
      'shared-auth.contracts',
      'ui.account-settings-dialog',
      'ui.legal-consent',
      'ui.messages',
      'workshop.access.ui',
      'workshop.administration.ui',
      'workshop.authoring.ui',
      'workshop.content.domain',
      'workshop.local-preview.client',
      'workshop.local-preview.components',
      'workshop.local-preview.explorer-messages',
      'workshop.local-preview.graph-messages',
      'workshop.local-preview.messages',
      'workshop.local-preview.workspace-messages',
      'workshop.local-preview.panel',
      'workshop.local-preview.session',
      'workshop.registry.domain',
      'workshop.registry.messages',
      'workshop.registry.ui.client',
      'workshop.review.ui',
      'workshop.review.ui.client',
      'workshop.review.ui.data',
      'workshop.shell.application-messages',
      'workshop.shell.ui',
    ],
    targetIds: ['i18n.core'],
  },
  {
    id: 'i18n-browser-entry-family',
    sourceIds: [
      'platform.embed',
      'i18n.react',
      'scripts.character-creator',
    ],
    targetIds: ['i18n.browser'],
  },
  {
    id: 'i18n-react-entry-family',
    sourceIds: [
      'auth.client',
      'auth.ui',
      'catalog.applause.client',
      'catalog.applause.ui',
      'catalog.changelog.ui',
      'catalog.character-detail.ui',
      'catalog.character.ui',
      'catalog.fortune.ui',
      'catalog.gallery.client',
      'catalog.gallery.ui',
      'catalog.lore.ui',
      'catalog.modal.client',
      'catalog.modal.embed.client',
      'catalog.modal.entry',
      'catalog.modal.frame',
      'catalog.modal.loading',
      'catalog.modal.media',
      'catalog.modal.portrait-controls',
      'catalog.modal.ui',
      'catalog.preferences.ui',
      'catalog.sharing.ui',
      'catalog.terms.popover.markdown',
      'ui.account-settings-dialog',
      'ui.dialog',
      'ui.drawer',
      'ui.feedback',
      'ui.legal-consent',
      'ui.mobile-shell',
      'ui.page-scroll-progress',
      'ui.search-mode',
      'ui.sheet',
      'ui.theme',
      'ui.toast',
      'ui.topbar',
      'workshop.access.ui',
      'workshop.administration.ui',
      'workshop.authoring.ui',
      'workshop.local-preview.components',
      'workshop.local-preview.panel',
      'workshop.local-preview.session',
      'workshop.registry.session',
      'workshop.registry.ui',
      'workshop.registry.ui.client',
      'workshop.review.ui',
      'workshop.review.ui.client',
      'workshop.review.ui.data',
      'workshop.shell.ui',
    ],
    targetIds: ['i18n.react'],
  },
  {
    id: 'localized-public-pathnames',
    sourceIds: [
      'catalog.gallery.client', 'catalog.preferences.ui', 'catalog.lore.ui',
      'workshop.shell.ui', 'workshop.authoring.ui', 'workshop.local-preview.panel', 'workshop.registry.ui.client',
    ],
    targetIds: ['i18n.routing'],
  },
  {
    id: 'wiki-public-navigation',
    sourceIds: ['catalog.changelog.client', 'catalog.changelog.modal-opening', 'catalog.gallery.client'],
    targetIds: ['platform.navigation'],
  },
  {
    id: 'workshop-public-navigation',
    sourceIds: [
      'workshop.administration.ui',
      'workshop.authoring.ui',
      'workshop.local-preview.panel',
      'workshop.registry.ui.client',
      'workshop.review.ui.client',
      'workshop.review.ui.routes',
      'workshop.shell.ui',
    ],
    targetIds: ['workshop.navigation'],
  },
  {
    id: 'ui-entry-family',
    sourceIds: uiEntryFamilySourceIds,
    targetIds: uiEntryFamilyTargetIds,
  },
  {
    id: 'schema-entry-family',
    sourceIds: schemaEntryFamilySourceIds,
    targetIds: schemaEntryFamilyTargetIds,
  },
];

const schemaAllowedEdges: AllowedEntryEdge[] = [
  { from: 'workshop.registry.action-slots', to: 'workshop.registry.domain' },
  ...['workshop.registry.ui', 'workshop.registry.ui.client', 'workshop.authoring.ui', 'workshop.local-preview.components', 'workshop.local-preview.panel', 'workshop.local-preview.session'].map((from) => ({ from, to: 'workshop.registry.action-slots' })),
  ...['workshop.local-preview.components', 'workshop.local-preview.session', 'workshop.local-preview.panel', 'workshop.local-preview.view-model'].map((from) => ({ from, to: 'workshop.local-preview.messages' })),
  ...['workshop.local-preview.components', 'workshop.local-preview.panel', 'workshop.local-preview.graph-messages', 'workshop.local-preview.workspace-messages'].map((from) => ({ from, to: 'workshop.local-preview.explorer-messages' })),
  { from: 'workshop.local-preview.explorer-messages', to: 'workshop.local-preview.messages' },
  { from: 'workshop.local-preview.components', to: 'workshop.local-preview.graph-messages' },
  ...['workshop.local-preview.components', 'workshop.local-preview.panel'].map((from) => ({ from, to: 'workshop.local-preview.workspace-messages' })),
  ...['workshop.registry.ui', 'workshop.registry.ui.client', 'workshop.registry.session'].map((from) => ({ from, to: 'workshop.registry.messages' })),

  ...uiEntries.filter((entry) => entry.id !== 'ui.messages').map((entry) => ({ from: entry.id, to: 'ui.messages' })),
  ...['catalog.modal.media', 'catalog.modal.frame', 'catalog.modal.entry', 'catalog.modal.portrait-controls'].map((from) => ({ from, to: 'catalog.modal.messages' })),
  { from: 'schema.canonical-json', to: 'schema.text' },
  { from: 'i18n.browser', to: 'i18n.internal' },
  { from: 'i18n.middleware', to: 'i18n.internal' },
];

const notificationAllowedEdges: AllowedEntryEdge[] = [
  { from: 'catalog.gallery.client', to: 'notifications.ui-notification-center' },
  { from: 'workshop.shell.ui', to: 'notifications.ui-notification-center' },
  { from: 'notifications.contracts', to: 'schema.text' },
  { from: 'notifications.contracts', to: 'schema.versioned-envelope' },
  { from: 'notifications.ui-notification-center', to: 'notifications.contracts' },
  { from: 'notifications.ui-notification-center', to: 'i18n.core' },
  { from: 'notifications.ui-notification-center', to: 'i18n.react' },
  { from: 'notifications.ui-notification-center', to: 'ui.button' },
  { from: 'notifications.ui-notification-center', to: 'ui.cn' },
  { from: 'notifications.ui-notification-center', to: 'ui.dialog' },
  { from: 'notifications.ui-notification-center', to: 'ui.drawer' },
  { from: 'notifications.ui-notification-center', to: 'ui.markdown' },
  { from: 'notifications.ui-notification-center', to: 'ui.mobile-shell' },
  { from: 'notifications.ui-notification-center', to: 'ui.toast' },
  { from: 'wiki.notifications.contracts', to: 'notifications.contracts' },
  { from: 'wiki.notifications.contracts', to: 'schema.versioned-envelope' },
  { from: 'wiki.notifications.server', to: 'notifications.contracts' },
  { from: 'wiki.notifications.server', to: 'schema.canonical-json' },
  { from: 'wiki.notifications.server', to: 'platform.http' },
  { from: 'wiki.notifications.server', to: 'wiki.notifications.contracts' },
  { from: 'wiki.notifications.server', to: 'wiki.notifications.provider' },
  { from: 'wiki.notifications.server', to: 'shared-auth.session-config' },
  { from: 'wiki.notifications.server', to: 'shared-auth.session-server' },
  { from: 'wiki.notifications.provider', to: 'wiki.notifications.contracts' },
  { from: 'wiki.notifications.actors', to: 'notifications.contracts' },
  { from: 'wiki.notifications.actors', to: 'wiki.notifications.contracts' },
  { from: 'wiki.notifications.actors', to: 'wiki.notifications.server' },
  { from: 'wiki.notifications.actors', to: 'schema.canonical-json' },
  { from: 'platform.providers.server', to: 'wiki.notifications.contracts' },
  { from: 'workshop.notifications.server', to: 'notifications.contracts' },
  { from: 'workshop.notifications.server', to: 'workshop.identity.domain' },
  { from: 'workshop.notifications.server', to: 'workshop.browser-json' },
  { from: 'workshop.notifications.provider', to: 'workshop.notifications.server' },
  { from: 'workshop.notifications.provider', to: 'notifications.contracts' },
  { from: 'workshop.notifications.ui', to: 'notifications.contracts' },
  { from: 'workshop.notifications.ui', to: 'workshop.administration.ui' },
  { from: 'workshop.notifications.ui', to: 'workshop.shell.ui' },
  { from: 'workshop.notifications.ui', to: 'i18n.core' },
  { from: 'workshop.notifications.ui', to: 'i18n.react' },
  { from: 'workshop.notifications.ui', to: 'ui.button' },
  { from: 'workshop.notifications.ui', to: 'ui.dialog' },
  { from: 'workshop.notifications.ui', to: 'ui.input' },
  { from: 'workshop.notifications.ui', to: 'ui.textarea' },
  { from: 'workshop.notifications.ui', to: 'ui.markdown' },
  { from: 'workshop.providers.server', to: 'notifications.contracts' },
  { from: 'workshop.providers.server', to: 'workshop.notifications.server' },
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
    'packages/notifications/src',
    'packages/cloudflare-waf/src',
    'tooling/cli/src',
    'packages/schema/src',
    'packages/i18n/src',
    'packages/rule-engine/src',
    'packages/search/src',
    'packages/webmcp/src',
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
    'packages/notifications/src',
    'packages/cloudflare-waf/src',
    'tooling/cli/src',
    'packages/schema/src',
    'packages/i18n/src',
    'packages/rule-engine/src',
    'packages/search/src',
    'packages/webmcp/src',
    'packages/ui/src',
  ],
  acyclicModuleRoots: ['apps/workshop/src/modules'],
  retiredSourceRoots,
  publicEntries: [
    ...corePublicEntries,
    ...catalogPackageEntries,
    ...scriptsPackageEntries,
    ...catalogDataEntries,
    ...schemaEntries,
    ...i18nEntries,
    ...ruleEngineEntries,
    ...searchEntries,
    ...webmcpEntries,
    ...notificationEntries,
    ...notificationAppEntries,
    ...monitoringEntries,
    ...checkIpEntries,
    ...sharedAuthEntries,
    ...uiEntries,
    ...workshopEntries,
  ],
  privateAreas,
  testSupportEntries,
  allowedEntryFamilies,
  allowedEntryEdges: [
    { from: 'catalog.modal.embed.protocol', to: 'rule-engine.engine' },
    { from: 'workshop.authoring.domain', to: 'rule-engine.engine' },
    { from: 'workshop.authoring.ui', to: 'rule-engine.engine' },
    { from: 'workshop.content.domain', to: 'rule-engine.engine' },
    { from: 'workshop.validation.server', to: 'rule-engine.engine' },
    ...legacyAllowedEntryEdges,
    ...monitoringAllowedEdges,
    ...cloudflareWafAllowedEdges,
    ...termsUiAllowedEdges,
    ...wikiCatalogClientDataAllowedEdges,
    ...catalogDataAllowedEdges,
    ...workshopProviderAllowedEdges,
    ...wikiProviderAllowedEdges,
    ...searchAllowedEdges,
    ...agentKnowledgeAllowedEdges,
    ...sharedAuthAllowedEdges,
    ...schemaAllowedEdges,
    ...notificationAllowedEdges,
  ],
};

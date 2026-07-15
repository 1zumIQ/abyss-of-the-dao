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

export type RatchetRule =
  | 'route-inbound-import'
  | 'client-server-type-import';

export type BoundaryRatchetException = {
  rule: RatchetRule;
  from: string;
  to: string;
  removeByPhase: number;
  reason: string;
};

export type ModuleBoundaryConfig = {
  strictSourceRoots: readonly string[];
  publicEntries: readonly PublicEntryDefinition[];
  privateAreas: readonly PrivateAreaDefinition[];
  allowedEntryEdges: readonly AllowedEntryEdge[];
  ratchetExceptions: readonly BoundaryRatchetException[];
};

const routeRatchet: readonly BoundaryRatchetException[] = [
  {
    rule: 'route-inbound-import',
    from: 'src/app/[version]/@modal/modal/[modalVersion]/characters/[name]/loading.tsx',
    to: 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx',
    removeByPhase: 6,
    reason: 'Background modal route currently reuses the intercepted loading adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/[version]/@modal/modal/[modalVersion]/characters/[name]/page.tsx',
    to: 'src/app/@modal/(.)[version]/characters/[name]/page.tsx',
    removeByPhase: 6,
    reason: 'Background modal route currently reuses the intercepted character adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/[version]/@modal/modal/[modalVersion]/lore/[category]/[entry]/loading.tsx',
    to: 'src/app/@modal/(.)[version]/lore/[category]/[entry]/loading.tsx',
    removeByPhase: 6,
    reason: 'Background modal route currently reuses the intercepted loading adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/[version]/@modal/modal/[modalVersion]/lore/[category]/[entry]/page.tsx',
    to: 'src/app/@modal/(.)[version]/lore/[category]/[entry]/page.tsx',
    removeByPhase: 6,
    reason: 'Background modal route currently reuses the intercepted lore adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/changelog/@modal/(..)[version]/characters/[name]/page.tsx',
    to: 'src/app/@modal/(.)[version]/characters/[name]/page.tsx',
    removeByPhase: 6,
    reason: 'Changelog interception currently re-exports the shared route adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/changelog/@modal/(..)[version]/lore/[category]/[entry]/page.tsx',
    to: 'src/app/@modal/(.)[version]/lore/[category]/[entry]/page.tsx',
    removeByPhase: 6,
    reason: 'Changelog interception currently re-exports the shared route adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/changelog/default.tsx',
    to: 'src/app/changelog/page.tsx',
    removeByPhase: 6,
    reason: 'Parallel-route fallback currently re-exports the changelog page adapter.',
  },
  {
    rule: 'route-inbound-import',
    from: 'src/app/share/share-page.tsx',
    to: 'src/app/[version]/(gallery)/page.tsx',
    removeByPhase: 6,
    reason: 'Share composition currently imports the Gallery route implementation.',
  },
];

export const moduleBoundaryConfig: ModuleBoundaryConfig = {
  strictSourceRoots: [
    'src/modules',
    'src/platform',
    'src/shared',
    'src/generated',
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
      id: 'catalog.versioning',
      sourceRoot: 'src/modules/catalog/versioning',
      entryFile: 'src/modules/catalog/versioning/index.ts',
      importPath: '@/modules/catalog/versioning',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.data.server',
      sourceRoot: 'src/modules/catalog/data/server',
      entryFile: 'src/modules/catalog/data/server/index.ts',
      importPath: '@/modules/catalog/data/server',
      runtimeKind: 'server',
    },
    {
      id: 'catalog.character.domain',
      sourceRoot: 'src/modules/catalog/character/domain',
      entryFile: 'src/modules/catalog/character/domain/index.ts',
      importPath: '@/modules/catalog/character/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.character.routes',
      sourceRoot: 'src/modules/catalog/character/routes',
      entryFile: 'src/modules/catalog/character/routes/index.ts',
      importPath: '@/modules/catalog/character/routes',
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
      id: 'catalog.lore.domain',
      sourceRoot: 'src/modules/catalog/lore/domain',
      entryFile: 'src/modules/catalog/lore/domain/index.ts',
      importPath: '@/modules/catalog/lore/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.lore.routes',
      sourceRoot: 'src/modules/catalog/lore/routes',
      entryFile: 'src/modules/catalog/lore/routes/index.ts',
      importPath: '@/modules/catalog/lore/routes',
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
      id: 'catalog.fortune.domain',
      sourceRoot: 'src/modules/catalog/fortune/domain',
      entryFile: 'src/modules/catalog/fortune/domain/index.ts',
      importPath: '@/modules/catalog/fortune/domain',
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
      id: 'catalog.search',
      sourceRoot: 'src/modules/catalog/search',
      entryFile: 'src/modules/catalog/search/index.ts',
      importPath: '@/modules/catalog/search',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.domain',
      sourceRoot: 'src/modules/catalog/terms/domain',
      entryFile: 'src/modules/catalog/terms/domain/index.ts',
      importPath: '@/modules/catalog/terms/domain',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.index',
      sourceRoot: 'src/modules/catalog/terms/index',
      entryFile: 'src/modules/catalog/terms/index/index.ts',
      importPath: '@/modules/catalog/terms/index',
      runtimeKind: 'browser-safe',
    },
    {
      id: 'catalog.terms.popover',
      sourceRoot: 'src/modules/catalog/terms/popover',
      entryFile: 'src/modules/catalog/terms/popover/index.ts',
      importPath: '@/modules/catalog/terms/popover',
      runtimeKind: 'browser-safe',
    },
  ],
  privateAreas: [
    {
      id: 'generated.catalog',
      sourceRoot: 'src/generated/catalog',
      runtimeKind: 'generated',
    },
  ],
  allowedEntryEdges: [
    { from: 'catalog.versioning', to: 'shared.lib' },
    { from: 'catalog.data.server', to: 'catalog.versioning' },
    { from: 'catalog.data.server', to: 'catalog.character.domain' },
    { from: 'catalog.data.server', to: 'catalog.lore.domain' },
    { from: 'catalog.data.server', to: 'catalog.fortune.domain' },
    { from: 'catalog.data.server', to: 'generated.catalog' },
    { from: 'catalog.character.domain', to: 'catalog.versioning' },
    { from: 'catalog.character.domain', to: 'shared.lib' },
    { from: 'catalog.character.routes', to: 'catalog.versioning' },
    { from: 'catalog.character.routes', to: 'shared.lib' },
    { from: 'catalog.character.query', to: 'catalog.versioning' },
    { from: 'catalog.character.query', to: 'catalog.data.server' },
    { from: 'catalog.character.query', to: 'catalog.character.domain' },
    { from: 'catalog.character.query', to: 'catalog.character.routes' },
    { from: 'catalog.character.query', to: 'shared.lib' },
    { from: 'catalog.character.ui', to: 'catalog.versioning' },
    { from: 'catalog.character.ui', to: 'catalog.character.domain' },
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
    { from: 'catalog.fortune.domain', to: 'catalog.versioning' },
    { from: 'catalog.fortune.domain', to: 'shared.lib' },
    { from: 'catalog.fortune.routes', to: 'catalog.versioning' },
    { from: 'catalog.fortune.routes', to: 'shared.lib' },
    { from: 'catalog.fortune.query', to: 'catalog.versioning' },
    { from: 'catalog.fortune.query', to: 'catalog.data.server' },
    { from: 'catalog.fortune.query', to: 'catalog.fortune.domain' },
    { from: 'catalog.fortune.query', to: 'catalog.fortune.routes' },
    { from: 'catalog.fortune.query', to: 'shared.lib' },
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
    { from: 'generated.catalog', to: 'catalog.versioning' },
    { from: 'generated.catalog', to: 'catalog.character.domain' },
    { from: 'generated.catalog', to: 'catalog.lore.domain' },
    { from: 'generated.catalog', to: 'catalog.fortune.domain' },
  ],
  ratchetExceptions: routeRatchet,
};

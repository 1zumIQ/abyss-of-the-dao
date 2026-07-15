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

const clientTypeRatchet: readonly BoundaryRatchetException[] = [
  {
    rule: 'client-server-type-import',
    from: 'src/components/LoreCatalogShell.tsx',
    to: 'src/server/lore-data.ts',
    removeByPhase: 6,
    reason: 'Lore browser-safe result types still live beside the legacy server query.',
  },
  {
    rule: 'client-server-type-import',
    from: 'src/components/LoreDirectory.tsx',
    to: 'src/server/lore-data.ts',
    removeByPhase: 6,
    reason: 'Lore browser-safe result types still live beside the legacy server query.',
  },
  {
    rule: 'client-server-type-import',
    from: 'src/components/LoreSearchNavigation.tsx',
    to: 'src/server/lore-data.ts',
    removeByPhase: 6,
    reason: 'Lore browser-safe result types still live beside the legacy server query.',
  },
];

export const moduleBoundaryConfig: ModuleBoundaryConfig = {
  strictSourceRoots: [
    'src/modules',
    'src/platform',
    'src/shared',
    'src/generated',
  ],
  // Register an entry only when its implementation is introduced in its migration phase.
  // Directory existence never makes a cross-module path public.
  publicEntries: [],
  // Private generated/adapter areas are also explicit so they cannot become accidental APIs.
  privateAreas: [],
  // Edges refer to exact public-entry/private-area IDs from the two registries above.
  allowedEntryEdges: [],
  ratchetExceptions: [...routeRatchet, ...clientTypeRatchet],
};

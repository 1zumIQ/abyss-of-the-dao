import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-data/src';

export default {
  packageEntries: {
    // Catalog contracts and search scoring are browser-safe; the data plane hooks are client code; queries, projections, asset manifests and search resources run on the server.
    runtimeKind: (_key, target) => target.includes('/src/client/') ? 'client' : target.includes('/src/server/') ? 'server' : 'browser-safe',
    toId: 'capability-directory',
    // The catalog image adapter and generated search assets are test support, which only tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
  },
  testSupportEntries: [
    {
      id: 'catalog-data.test.image-adapter',
      entryFile: 'packages/catalog-data/testing/image-adapter.tsx',
      importPath: '@daoyuan/catalog-data/testing/image-adapter',
    },
    {
      id: 'catalog-data.test.search-assets',
      entryFile: 'packages/catalog-data/testing/search-assets.ts',
      importPath: '@daoyuan/catalog-data/testing/search-assets',
    },
  ],
  allowedEdges: {
    'catalog-data.client': [
      'catalog-data.domain',
      'catalog-data.search',
      'content.versioning',
      'data.search-metadata',
      'schema.versioned-envelope',
      'search.provider',
      'search.ranking',
      'wiki-observability.client',
    ],
    'catalog-data.domain': [
      'content.character.domain',
      'content.lore.domain',
      'content.modal.asset',
      'content.versioning',
      'data.artifacts',
      'schema.versioned-envelope',
      'ui.image',
    ],
    'catalog-data.search': [
      'content.search',
      'content.versioning',
      'schema.canonical-json',
      'search.orama',
      'search.provider',
      'search.ranking',
      'search.substring',
    ],
    'catalog-data.server': [
      'catalog-data.domain',
      'catalog-data.search',
      'content.character.domain',
      'content.character.routes',
      'content.images',
      'content.lore.domain',
      'content.lore.routes',
      'content.search',
      'content.versioning',
      'data.search-metadata',
      'data.server',
      'schema.canonical-json',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

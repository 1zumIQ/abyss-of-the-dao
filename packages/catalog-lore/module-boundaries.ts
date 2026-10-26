import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-lore/src';

export default {
  packageEntries: {
    // Lore navigation, directory and entry views are client code; ranked result grouping is browser-safe.
    runtimeKind: (_key, target) => target.includes('/src/search/') ? 'browser-safe' : 'client',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'catalog-lore.client': ['catalog-data.client', 'content.versioning'],
    'catalog-lore.ui': [
      'content.lore.domain',
      'content.lore.routes',
      'content.versioning',
      'i18n.core',
      'i18n.react',
    ],
    'catalog-lore.views': [
      'catalog-data.client',
      'catalog-data.search',
      'catalog-lore.client',
      'catalog-lore.ui',
      'content.character.domain',
      'content.lore.domain',
      'content.lore.routes',
      'content.terms.domain',
      'content.terms.index',
      'content.versioning',
      'i18n.core',
      'i18n.react',
      'i18n.routing',
      'search.query',
      'ui.badge',
      'ui.button',
      'ui.drawer',
      'ui.intent-prefetch-link',
      'ui.mobile-shell',
      'wiki-ui.search',
      'wiki-ui.shell',
      'wiki-ui.terms',
      'catalog-lore.search',
    ],
    'catalog-lore.search': ['content.lore.domain'],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

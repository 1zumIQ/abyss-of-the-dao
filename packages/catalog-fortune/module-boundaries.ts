import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-fortune/src';

export default {
  packageEntries: {
    // The fortune directory, gallery and their description hook are client code.
    runtimeKind: () => 'client',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'catalog-fortune.ui': [
      'catalog-data.client',
      'catalog-data.domain',
      'catalog-data.search',
      'catalog-fortune.client',
      'content.fortune.domain',
      'content.versioning',
      'i18n.core',
      'i18n.react',
      'search.query',
      'ui.badge',
      'ui.button',
      'ui.drawer',
      'ui.mobile-shell',
      'ui.window-virtualizer',
      'wiki-ui.search',
      'wiki-ui.shell',
    ],
    'catalog-fortune.client': ['catalog-data.client', 'catalog-data.domain', 'content.versioning'],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

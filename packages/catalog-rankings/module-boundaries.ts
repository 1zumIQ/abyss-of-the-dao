import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-rankings/src';

export default {
  packageEntries: {
    // Rankings presentation contracts are browser-safe; board resolution and presentation run on the server; the rankings views are client code.
    runtimeKind: (_key, target) => target.includes('/src/server/') ? 'server' : target.includes('/src/presentation/') ? 'browser-safe' : 'client',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'catalog-rankings.server': [
      'applause.application',
      'applause.domain',
      'catalog-data.domain',
      'catalog-data.server',
      'catalog-rankings.presentation',
      'content.character.domain',
      'content.character.registry',
      'content.character.routes',
      'content.versioning',
    ],
    'catalog-rankings.presentation': ['applause.application', 'catalog-data.domain'],
    'catalog-rankings.ui': [
      'applause.application',
      'applause.domain',
      'applause.rank-badge',
      'catalog-preferences.client',
      'catalog-rankings.presentation',
      'content.versioning',
      'i18n.core',
      'i18n.react',
      'ui.badge',
      'ui.image-components',
      'ui.mobile-shell',
      'ui.popover',
      'wiki-ui.character',
      'wiki-ui.shell',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

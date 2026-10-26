import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/catalog-changelog/src';

export default {
  packageEntries: {
    // Changelog projection runs on the server; the timeline, its modal navigation state and character links are client code.
    runtimeKind: (_key, target) => target.includes('/src/server/') ? 'server' : 'client',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  privateAreas: [
    // The changelog item model is shared by the projection, timeline and modal navigation.
    { id: 'catalog-changelog.internal', sourceRoot: `${root}/internal`, runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'catalog-changelog.ui': [
      'catalog-changelog.client',
      'catalog-changelog.internal',
      'catalog-changelog.modal-opening',
      'catalog-modal.routes',
      'content.character.routes',
      'content.versioning',
      'i18n.core',
      'i18n.react',
      'ui.image-components',
      'ui.window-virtualizer',
      'wiki-ui.character',
      'wiki-ui.shell',
    ],
    'catalog-changelog.server': ['catalog-changelog.internal', 'content.versioning', 'data.server'],
    'catalog-changelog.internal': ['content.versioning', 'data.artifacts'],
    'catalog-changelog.modal-opening': [
      'catalog-data.domain',
      'catalog-modal.client',
      'catalog-modal.routes',
      'ui.intent-prefetch-link',
      'wiki-ui.routing',
    ],
    'catalog-changelog.client': [
      'catalog-changelog.internal',
      'catalog-modal.client',
      'catalog-modal.contracts',
      'catalog-modal.routes',
      'content.versioning',
      'wiki-ui.routing',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

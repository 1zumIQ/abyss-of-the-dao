import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Markdown representations read Data indexes on the server; paths and
    // content negotiation also run in the request proxy.
    runtimeKind: (key) => key === './markdown' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'publishing.markdown': [
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.terms.domain',
      'content.versioning',
      'data.server',
      'publishing.paths',
    ],
    'publishing.paths': ['content.lore.domain', 'content.lore.routes', 'content.versioning'],
  },
  srcTopLevelRoots: ['packages/publishing/src'],
  strictSourceRoots: ['packages/publishing/src'],
} satisfies WorkspaceBoundaries;

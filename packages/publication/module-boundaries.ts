import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The release lifecycle model is one browser-safe capability with several entry files.
    runtimeKind: 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'publication.domain': [
      'domain.mod-content',
      'domain.submission',
      'domain.dymod',
      'domain.assets',
      'domain.resolution',
      'rule-engine.engine',
    ],
  },
  entryFamilies: {
    'schema-entry-family': ['publication.domain'],
  },
  srcTopLevelRoots: ['packages/publication/src'],
  strictSourceRoots: ['packages/publication/src'],
} satisfies WorkspaceBoundaries;

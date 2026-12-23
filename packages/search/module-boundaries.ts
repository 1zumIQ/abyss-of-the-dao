import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  allowedEdges: {
    'search.provider': ['effect-kit.failure-run', 'effect-kit.ports', 'effect-kit.run', 'search.ranking'],
    'search.query-pinyin': ['search.query'],
    'search.orama': ['effect-kit.ports', 'search.contracts', 'search.provider', 'search.query', 'search.query-pinyin', 'search.ranking'],
    'search.substring': ['effect-kit.ports', 'search.document', 'search.provider', 'search.ranking', 'search.query'],
    'search.contracts': ['search.provider', 'search.ranking', 'search.query'],
    'search.resource': ['crypto.sha256', 'effect-kit.ports', 'search.contracts'],
    'search.build': ['effect-kit.ports', 'search.contracts', 'search.resource', 'search.orama'],
    'search.document': ['search.contracts', 'search.query'],
    'search.artifacts-provider': ['effect-kit.failure-run', 'effect-kit.ports', 'effect-kit.run', 'search.contracts', 'search.ranking', 'search.resource', 'search.substring', 'search.provider', 'search.orama'],
  },
  entryFamilies: {
    'schema-entry-family': [
      'search.provider',
      'search.ranking',
      'search.query',
      'search.query-pinyin',
      'search.orama',
      'search.substring',
      'search.contracts',
      'search.resource',
      'search.build',
      'search.document',
      'search.artifacts-provider',
    ],
  },
  strictSourceRoots: ['packages/search/src'],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  allowedEdges: {
    'search.provider': ['search.ranking'],
    'search.query-pinyin': ['search.query'],
    'search.orama': ['search.provider', 'search.query', 'search.query-pinyin', 'search.ranking'],
    'search.substring': ['search.provider', 'search.ranking'],
  },
  entryFamilies: {
    'schema-entry-family': [
      'search.provider',
      'search.ranking',
      'search.query',
      'search.query-pinyin',
      'search.orama',
      'search.substring',
    ],
  },
  srcTopLevelRoots: ['packages/search/src'],
  strictSourceRoots: ['packages/search/src'],
} satisfies WorkspaceBoundaries;

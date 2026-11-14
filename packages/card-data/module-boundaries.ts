import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './opening/build' ? 'build' : 'browser-safe',
    grouping: 'file',
  },
  privateAreas: [
    { id: 'card-data.versions.build', sourceRoot: 'packages/card-data/src/versions', runtimeKind: 'build' },
    { id: 'card-data.manifests.build', sourceRoot: 'packages/card-data/src/manifests/build', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'card-data.character-pools': ['domain.tavern'],
    'card-data.manifests': ['rules.card-manifest-integrity', 'domain.card-manifest', 'content.versioning'],
    'card-data.manifests.build': [
      'domain.entry-content',
      'domain.dymod',
      'domain.tavern',
      'rules.card-manifest-integrity',
      'rules.tavern-projection',
      'domain.card-manifest',
      'content.versioning',
      'data.paths',
    ],
    'card-data.opening': ['rules.opening', 'domain.opening', 'card-data.opening-contracts', 'content.versioning'],
    'card-data.versions.build': [
      'card-data.manifests.build',
      'card-data.opening-build',
      'data.version-definitions',
      // The cardVersions provision behind `daoyuan version` checks and validation.
      'content.versioning',
      'data.card-file',
      'data.catalog-version-validation',
      'card-data.manifests',
      'card-data.character-pools',
      'card-data.opening',
      'cli.operation',
      'app-manifest.provisions',
      'domain.card-manifest',
    ],
    'card-data.opening-contracts': ['content.versioning'],
    'card-data.opening-build': ['data.source-json', 'card-data.opening-contracts', 'data.paths', 'content.versioning'],
  },
  entryFamilies: {
    'ui-entry-family': ['card-data.manifests', 'card-data.character-pools'],
    'schema-entry-family': ['card-data.manifests', 'card-data.character-pools', 'card-data.manifests.build'],
  },
  srcTopLevelRoots: ['packages/card-data/src'],
  strictSourceRoots: ['packages/card-data/src/manifests'],
} satisfies WorkspaceBoundaries;

import type { ModuleRuntimeKind } from '../../tooling/verification/module-boundaries/config.ts';
import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const cardDataKinds: Readonly<Record<string, ModuleRuntimeKind>> = {
  './opening/build': 'build',
  './version-compatibility': 'build',
  './version-artifacts': 'build',
};

export default {
  packageEntries: {
    runtimeKind: (key) => cardDataKinds[key] ?? 'browser-safe',
    grouping: 'file',
  },
  privateAreas: [
    { id: 'card-data.manifests.build', sourceRoot: 'packages/card-data/src/manifests/build', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'card-data.manifests': ['rules.card-manifest-integrity', 'domain.card-manifest', 'content.versioning', 'effect-kit.ports', 'effect-kit.run'],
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
    'card-data.opening': ['rules.opening', 'domain.opening', 'card-data.opening-contracts', 'content.versioning', 'schema.deep-freeze'],
    // Compatibility evidence and artifact generation behind `daoyuan version`.
    'card-data.version-compatibility': [
      'card-data.manifests.build',
      'card-data.opening-build',
      'content.versioning',
      'domain.card-manifest',
    ],
    'card-data.version-artifacts': [
      'card-data.manifests.build',
      'card-data.opening-build',
      'data.version-definitions',
      'effect-kit.run',
    ],
    'card-data.opening-contracts': ['content.versioning'],
    'card-data.opening-build': [
      'data.source-json',
      'card-data.opening-contracts',
      'data.paths',
      'content.versioning',
      'effect-kit.ports',
    ],
  },
  entryFamilies: {
    'schema-entry-family': ['card-data.manifests', 'card-data.character-pools', 'card-data.manifests.build'],
  },
  srcTopLevelRoots: ['packages/card-data/src'],
  strictSourceRoots: ['packages/card-data/src/manifests'],
} satisfies WorkspaceBoundaries;

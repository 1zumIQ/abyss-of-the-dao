import type { ModuleRuntimeKind } from '../../tooling/verification/module-boundaries/config.ts';
import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const cardDataKinds: Readonly<Record<string, ModuleRuntimeKind>> = {
  './source-originals': 'server',
  './source-originals/files': 'build',
  './opening/build': 'build',
  './version-compatibility': 'build',
  './version-artifacts': 'build',
};

export default {
  packageEntries: {
    skip: (key) => key.includes('/testing/'),
    runtimeKind: (key) => cardDataKinds[key] ?? 'browser-safe',
    grouping: 'file',
  },
  testSupportEntries: [{
    id: 'card-data.test.directory-injection-vectors',
    entryFile: 'packages/card-data/src/directory-injection/testing/vectors.ts',
    importPath: '@daoyuan/card-data/directory-injection/testing/vectors',
  }],
  privateAreas: [
    { id: 'card-data.manifests.build', sourceRoot: 'packages/card-data/src/manifests/build', runtimeKind: 'build' },
    // The card source records that manifest bindings name, shared by the builder and the originals reader.
    { id: 'card-data.card-source', sourceRoot: 'packages/card-data/src/card-source', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'card-data.bundles': ['card-data.card-source', 'content.workshop-identity', 'domain.tavern'],
    'card-data.character-pools': ['domain.card-manifest'],
    // Whether installed injection filters the directories now, decided once for chat and Preview.
    'card-data.directory-injection': ['card-data.bundles', 'card-data.directory-injection-contract', 'content.workshop-identity', 'domain.tavern'],
    'card-data.directory-injection-messages': ['card-data.directory-injection-contract', 'i18n.core'],
    'card-data.manifests': ['rules.card-manifest-integrity', 'domain.card-manifest', 'content.versioning', 'effect-kit.ports', 'effect-kit.run'],
    'card-data.card-source': ['domain.card-manifest', 'domain.tavern', 'rules.tavern-projection', 'schema.canonical-json'],
    // Built-in entry originals from registered card source, verified against the published manifests,
    // and the card originals documents built from them.
    'card-data.source-originals': [
      'card-data.bundles',
      'card-data.card-source',
      'card-data.manifests',
      'domain.card-manifest',
      'domain.entry-content',
      'domain.entry-patch',
      'domain.tavern',
      'rules.tavern-projection',
      'schema.canonical-json',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    // The registered card source files themselves, for the Workshop build and tests.
    'card-data.source-originals-files': ['data.paths', 'domain.card-manifest', 'effect-kit.ports', 'effect-kit.run'],
    // Card originals documents as browsers read them: downloaded, decoded and verified against the manifest.
    'card-data.card-originals': [
      'content.zones',
      'effect-kit.timer-port',
      'domain.card-manifest',
      'domain.entry-content',
      'domain.entry-patch',
      'domain.tavern',
      'rules.tavern-projection',
      'schema.canonical-json',
    ],
    // The official character-pool DLC releases, generated from the character Regex contract.
    'card-data.character-pool-dlc': [
      'content.versioning',
      'domain.entry-content',
      'domain.entry-patch',
      'domain.tavern',
    ],
    'card-data.manifests.build': [
      'content.character.registry',
      'content.workshop-identity',
      'card-data.card-source',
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
      'domain.opening',
    ],
    'card-data.version-artifacts': [
      'card-data.manifests.build',
      'card-data.opening-build',
      'data.version-definitions',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'card-data.opening-contracts': ['content.fortune.domain', 'content.versioning'],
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
    // Derives the published Entry Content of built-in Scripts from the card's host records.
    'entry-kind-host-abi': ['card-data.source-originals'],
  },
  strictSourceRoots: ['packages/card-data/src/manifests'],
} satisfies WorkspaceBoundaries;

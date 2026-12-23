import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/**
 * The data packages' bindings to the `daoyuan` capabilities. They have no
 * public entry: the CLI kernel loads `daoyuan.config.ts` by path, as it loads
 * an App's. Each binding reaches the data packages through their exports only,
 * so the packages themselves depend on neither the App manifest nor the CLI.
 */
export default {
  privateAreas: [
    { id: 'data-operations.catalog-images', sourceRoot: 'tooling/data-operations/src/catalog-images.ts', runtimeKind: 'build' },
    { id: 'data-operations.catalog-versions', sourceRoot: 'tooling/data-operations/src/catalog-versions.ts', runtimeKind: 'build' },
    { id: 'data-operations.card-versions', sourceRoot: 'tooling/data-operations/src/card-versions.ts', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'data-operations.catalog-images': [
      'app-manifest.provisions',
      'cli.operation',
      'content.versioning',
      'effect-kit.ports',
      'effect-kit.run',
      'data.image-cleanup',
      'data.image-manifest',
      'data.image-sync',
    ],
    'data-operations.catalog-versions': [
      'app-manifest.provisions',
      'cli.operation',
      'content.versioning',
      'effect-kit.ports',
      'effect-kit.run',
      'data.card-file',
      'data.catalog-build',
      'data.extraction-config',
      'data.image-index-snapshot',
      'data.paths',
      'data.source-diff',
      'data.term-summaries-generate',
      'data.version-registration',
    ],
    'data-operations.card-versions': [
      'app-manifest.provisions',
      'cli.command',
      'cli.failure',
      'cli.operation',
      'content.versioning',
      'effect-kit.ports',
      'effect-kit.run',
      'card-data.character-pools',
      'card-data.manifests',
      'card-data.opening',
      'card-data.version-artifacts',
      'card-data.version-compatibility',
      'data.card-file',
      'data.catalog-version-validation',
      'data.version-definitions',
    ],
  },
  strictSourceRoots: ['tooling/data-operations/src'],
} satisfies WorkspaceBoundaries;

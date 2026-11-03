import type { ModuleRuntimeKind } from '../../tooling/verification/module-boundaries/config.ts';
import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const dataKinds: Readonly<Record<string, ModuleRuntimeKind>> = {
  './server': 'server',
  './server/catalog': 'server',
  './image-normalizer': 'server',
  './paths': 'build',
  './term-summaries': 'build',
  './term-summaries/generate': 'build',
  './version-definitions': 'build',
  './ops/images/contract': 'build',
};

export default {
  packageEntries: {
    runtimeKind: (key) => dataKinds[key] ?? 'browser-safe',
    // Test helpers are test-support entries, which only unit tests may import.
    // The `daoyuan` CLI imports operation contracts eagerly, so they are build
    // entries; it loads operation implementations by specifier inside its
    // worker, outside the production graph, so those register no entry.
    skip: (key) => key.startsWith('./testing/') || (key.startsWith('./ops/') && !key.endsWith('/contract')),
    grouping: 'file',
  },
  privateAreas: [
    { id: 'data.versions.build', sourceRoot: 'packages/data/src/versions', runtimeKind: 'build' },
    { id: 'generated.catalog', sourceRoot: 'packages/data/generated/catalog', runtimeKind: 'generated' },
    { id: 'data.term-summaries.contract', sourceRoot: 'packages/data/src/term-summaries/contracts.ts', runtimeKind: 'browser-safe' },
    { id: 'data.term-summaries.prompt', sourceRoot: 'packages/data/src/term-summaries/prompt.ts', runtimeKind: 'browser-safe' },
    { id: 'generated.public', sourceRoot: 'packages/data/generated/public', runtimeKind: 'generated' },
  ],
  testSupportEntries: [
    { id: 'data.test.search-assets', entryFile: 'packages/data/testing/search-assets.ts', importPath: '@daoyuan/data/testing/search-assets' },
    {
      id: 'data.test.staged-version-definitions',
      entryFile: 'packages/data/src/versions/testing/staged-definitions.ts',
      importPath: '@daoyuan/data/testing/staged-definitions',
    },
  ],
  allowedEdges: {
    'data.version-definitions': ['content.versioning'],
    'data.versions.build': ['data.version-definitions', 'data.paths', 'content.versioning', 'content.images'],
    'data.paths': ['content.versioning'],
    'data.server': [
      'content.versioning',
      'content.character.domain',
      'content.lore.domain',
      'generated.catalog',
      'data.artifacts',
      'data.search-metadata',
      'content.search',
      'data.search',
      'search.resource',
      'search.contracts',
      'data.term-summaries.contract',
    ],
    'data.server-catalog': ['data.server', 'content.character.domain', 'content.lore.domain', 'content.versioning'],
    'data.search': ['content.versioning', 'content.search', 'data.search-metadata', 'search.artifacts-provider', 'search.resource', 'search.contracts'],
    'generated.catalog': ['content.versioning'],
    'data.artifacts': ['content.versioning', 'content.character.domain', 'content.lore.domain', 'content.images'],
    'data.search-metadata': ['content.versioning'],
    'data.term-summaries': [
      'data.term-summaries.contract',
      'data.term-summaries.prompt',
      'content.versioning',
      'content.character.domain',
      'content.lore.domain',
      'content.terms.index',
    ],
    'data.term-summaries-generate': [
      'data.artifacts',
      'data.paths',
      'data.term-summaries',
      'data.term-summaries.contract',
      'data.term-summaries.prompt',
      'content.versioning',
      'content.character.domain',
      'content.lore.domain',
      'content.terms.index',
    ],
    'data.term-summaries.contract': ['content.versioning', 'schema.versioned-envelope'],
    'data.ops-images-contract': ['cli.operation'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['data.term-summaries.prompt'],
    'ui-entry-family': [
      'data.server',
      'data.image-normalizer',
      'data.artifacts',
      'data.search-metadata',
      'data.paths',
      'data.term-summaries',
      'data.term-summaries-generate',
    ],
    'schema-entry-family': [
      'data.server',
      'data.image-normalizer',
      'data.artifacts',
      'data.search-metadata',
      'data.paths',
      'data.term-summaries',
      'data.term-summaries-generate',
      'generated.catalog',
      'generated.public',
    ],
  },
  srcTopLevelRoots: ['packages/data/src', 'packages/data/generated'],
  strictSourceRoots: ['packages/data/src/server', 'packages/data/generated'],
} satisfies WorkspaceBoundaries;

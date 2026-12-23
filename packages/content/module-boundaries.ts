import type { ModuleRuntimeKind } from '../../tooling/verification/module-boundaries/config.ts';
import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const contentKinds: Readonly<Record<string, ModuleRuntimeKind>> = {
  './wiki-dataset/visibility': 'client',
};

export default {
  packageEntries: {
    runtimeKind: (key) => contentKinds[key] ?? 'browser-safe',
    toId: (key) => `content.${key.slice(2).replaceAll('/', '.')}`,
    grouping: 'directory',
  },
  allowedEdges: {
    'content.character.registry': ['schema.versioned-envelope'],
    'content.modal.asset': ['content.character.domain', 'content.versioning', 'schema.versioned-envelope'],
    'content.character.domain': ['content.versioning', 'content.images'],
    'content.character.routes': ['content.versioning', 'content.character.domain'],
    'content.lore.domain': ['content.versioning', 'content.images'],
    'content.lore.routes': ['content.versioning', 'content.lore.domain'],
    'content.fortune.domain': ['content.versioning'],
    'content.terms.domain': [
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.wiki-dataset',
    ],
    'content.terms.index': [
      'content.terms.domain',
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.wiki-dataset',
    ],
    'content.terms.markdown-text': [
      'content.template-markdown',
      'content.versioning',
      'content.character.routes',
      'content.lore.routes',
      'content.terms.domain',
    ],
    'content.search': [
      'content.versioning',
      'content.wiki-dataset',
      'content.workshop-identity',
      'search.contracts',
      'search.resource',
    ],
    'content.workshop-identity': ['content.versioning', 'content.images', 'content.zones'],
    'content.workshop-search': [
      'content.search',
      'content.wiki-dataset',
      'content.workshop-identity',
      'search.contracts',
      'search.resource',
    ],
    'content.workshop-search-build': [
      'content.search',
      'content.wiki-dataset',
      'content.workshop-search',
      'effect-kit.run',
      'search.build',
      'search.contracts',
      'search.document',
      'search.resource',
    ],
    'content.wiki-dataset.visibility': ['content.wiki-dataset', 'effect-kit.ports', 'effect-kit.run'],
    'content.wiki-dataset': [
      'content.character.domain',
      'content.images',
      'content.lore.domain',
      'content.workshop-identity',
      'schema.text',
      'schema.versioned-envelope',
      'search.resource',
    ],
  },
  entryFamilies: {
    'schema-entry-family': [
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.fortune.domain',
      'content.images',
      'content.search',
      'content.workshop-search',
      'content.workshop-search-build',
      'content.terms.domain',
      'content.terms.index',
    ],
  },
  strictSourceRoots: ['packages/content/src'],
} satisfies WorkspaceBoundaries;

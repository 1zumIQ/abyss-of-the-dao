import type { ModuleRuntimeKind } from '../../tooling/verification/module-boundaries/config.ts';
import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const contentKinds: Readonly<Record<string, ModuleRuntimeKind>> = {
  './terms/popover/markdown': 'client',
};

export default {
  packageEntries: {
    runtimeKind: (key) => contentKinds[key] ?? 'browser-safe',
    toId: (key) => `content.${key.slice(2).replaceAll('/', '.')}`,
    skip: (key) => key === './terms/popover/markdown.css',
    grouping: 'directory',
  },
  allowedEdges: {
    'content.character.registry': ['schema.versioned-envelope'],
    'content.modal.asset': ['content.character.domain', 'content.versioning', 'schema.versioned-envelope'],
    'content.terms.popover.markdown': [
      'content.terms.domain',
      'content.terms.popover',
      'modal.frame',
      'ui.markdown',
      'search.query',
    ],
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
    ],
    'content.terms.index': [
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
    ],
    'content.terms.popover': ['modal.embed.protocol', 'modal.escape', 'content.terms.domain'],
    'content.search': ['content.versioning', 'search.contracts', 'search.resource'],
    'content.agent-knowledge': [
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.versioning',
      'schema.versioned-envelope',
    ],
  },
  entryFamilies: {
    'i18n-core-entry-family': [
      'content.terms.popover',
      'content.terms.popover.markdown',
    ],
    'i18n-react-entry-family': [
      'content.terms.popover.markdown',
    ],
    'ui-entry-family': [
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.fortune.domain',
      'content.images',
      'content.search',
      'content.terms.domain',
      'content.terms.index',
      'content.terms.popover',
      'content.terms.popover.markdown',
    ],
    'schema-entry-family': [
      'content.versioning',
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.fortune.domain',
      'content.images',
      'content.search',
      'content.terms.domain',
      'content.terms.index',
      'content.terms.popover',
      'content.terms.popover.markdown',
    ],
  },
  srcTopLevelRoots: ['packages/content/src'],
  strictSourceRoots: ['packages/content/src'],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Share storage, link creation, landing resolution and OG rendering are server capabilities.
    runtimeKind: (key) => {
      if (key === './server' || key.startsWith('./server/') || key === './og' || key === './og/wiki-subjects') return 'server';
      return key.startsWith('./client') || key.startsWith('./ui') ? 'client' : 'browser-safe';
    },
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'sharing.og': [
      'content.character.domain',
      'content.images',
      'content.terms.markdown-text',
      'content.versioning',
      'content.wiki-dataset',
      'i18n.core',
      'schema.versioned-envelope',
      'sharing.domain',
      'sharing.server',
      'effect-kit.ports',
    ],
    'sharing.server': [
      'content.character.domain',
      'content.versioning',
      'content.workshop-identity',
      'i18n.core',
      'i18n.routing',
      'monitoring.repeated-failures',
      'redis.server',
      'schema.base64',
      'schema.text',
      'schema.versioned-envelope',
      'sharing.domain',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'sharing.ui': [
      'i18n.core',
      'i18n.react',
      'i18n.routing',
      'sharing.domain',
      'sharing.client',
      'modal.frame',
      'ui.button',
      'ui.clipboard',
      'ui.grid-geometry',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'sharing.domain': [
      'content.character.domain',
      'content.versioning',
      'content.wiki-dataset',
      'content.workshop-identity',
      'content.zones',
      'i18n.core',
    ],
    'sharing.client': ['content.wiki-dataset.visibility', 'sharing.domain', 'effect-kit.defect', 'effect-kit.run'],
  },
  entryFamilies: {
    'ui-entry-family': ['sharing.domain'],
    'schema-entry-family': ['sharing.domain', 'sharing.client', 'sharing.ui'],
  },
  strictSourceRoots: ['packages/sharing/src'],
} satisfies WorkspaceBoundaries;

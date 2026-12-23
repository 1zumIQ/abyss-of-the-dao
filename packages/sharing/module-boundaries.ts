import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Share storage, link creation, landing resolution and OG rendering are server capabilities.
    runtimeKind: (key) => {
      if (key === './server' || key.startsWith('./server/') || key === './og') return 'server';
      return key.startsWith('./client') || key.startsWith('./ui') ? 'client' : 'browser-safe';
    },
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'sharing.og': ['content.character.domain', 'content.terms.markdown-text', 'content.versioning', 'i18n.core', 'monitoring.failure-reference', 'sharing.domain', 'sharing.server', 'effect-kit.ports', 'effect-kit.run'],
    'sharing.server': [
      'content.character.domain',
      'content.versioning',
      'i18n.core',
      'i18n.routing',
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
      'content.versioning',
      'content.character.domain',
      'sharing.domain',
      'sharing.client',
      'modal.frame',
      'ui.button',
      'ui.clipboard',
      'ui.grid-geometry',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'sharing.domain': ['content.versioning', 'content.character.domain'],
    'sharing.client': ['sharing.domain', 'effect-kit.defect', 'effect-kit.run'],
  },
  entryFamilies: {
    'ui-entry-family': ['sharing.domain'],
    'schema-entry-family': ['sharing.domain', 'sharing.client', 'sharing.ui'],
  },
  strictSourceRoots: ['packages/sharing/src'],
} satisfies WorkspaceBoundaries;

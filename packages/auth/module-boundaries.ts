import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    idPrefix: 'shared-auth',
    // Wiki's issuer and consumer mechanisms run on the server, except its
    // runtime configuration schemas (browser-safe) and its auth client and
    // dialogs (client code).
    runtimeKind: (key) => {
      const subpath = key.slice(2);
      if (subpath === 'wiki/client' || subpath.startsWith('wiki/ui')) return 'client';
      if (subpath.startsWith('wiki/') && subpath !== 'wiki/config') return 'server';
      return subpath.startsWith('server/') || subpath.endsWith('/server') ? 'server' : 'browser-safe';
    },
    idMap: {
      './server/dpop-consumer': 'shared-auth.dpop-consumer-server',
      './server/principal': 'shared-auth.principal-server',
    },
    // The DPoP consumer request fixture is test support, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  testSupportEntries: [
    {
      id: 'shared-auth.test.dpop-consumer-request',
      entryFile: 'packages/auth/testing/dpop-consumer-request.ts',
      importPath: '@daoyuan/auth/testing/dpop-consumer-request',
    },
  ],
  allowedEdges: {
    'shared-auth.contracts': ['schema.discord-avatar'],
    'shared-auth.consumer-subject-config': ['schema.base64', 'schema.runtime-environment', 'shared-auth.session-config'],
    'shared-auth.external-auth-host': ['shared-auth.contracts', 'ui.embed-parent-window'],
    'shared-auth.browser': ['crypto.ed25519', 'crypto.ed25519-keys', 'crypto.errors', 'crypto.native', 'crypto.p256', 'crypto.sha256', 'monitoring.request-lifetime', 'shared-auth.contracts'],
    'shared-auth.session-server': ['shared-auth.contracts', 'shared-auth.session-config'],
    'shared-auth.principal-server': ['shared-auth.contracts', 'shared-auth.session-config', 'shared-auth.session-server'],
    'shared-auth.dpop-consumer-server': ['crypto.ed25519-keys', 'redis.server', 'shared-auth.contracts', 'shared-auth.session-config'],
    'shared-auth.wiki-dpop-consumer': [
      'http.request-body',
      'redis.server',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.dpop-consumer-server',
      'shared-auth.wiki-session',
    ],
    'shared-auth.wiki-client': ['i18n.react', 'shared-auth.browser', 'shared-auth.contracts'],
    'shared-auth.wiki-session': [
      'shared-auth.contracts',
      'shared-auth.session-server',
      'shared-auth.wiki-config',
    ],
    'shared-auth.wiki-external-embed': [
      'http.request-body',
      'redis.server',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.wiki-session',
    ],
    'shared-auth.wiki-ui': [
      'i18n.core',
      'i18n.react',
      'shared-auth.contracts',
      'ui.feedback',
      'ui.legal-consent',
    ],
    'shared-auth.wiki-embed-session': [
      'http.request-body',
      'redis.server',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.wiki-session',
    ],
    'shared-auth.wiki-config': ['shared-auth.session-config'],
    'shared-auth.wiki-discord-oauth': [
      'monitoring.failure-phase',
      'shared-auth.wiki-dpop-consumer',
      'shared-auth.wiki-external-embed',
      'shared-auth.wiki-embed-session',
      'shared-auth.wiki-session',
      'http.request-body',
      'i18n.core',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.wiki-config',
    ],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['shared-auth.browser', 'shared-auth.contracts'],
    'schema-entry-family': [
      'shared-auth.browser',
      'shared-auth.contracts',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'shared-auth.dpop-consumer-server',
      'shared-auth.principal-server',
    ],
  },
  srcTopLevelRoots: ['packages/auth/src'],
  strictSourceRoots: ['packages/auth/src'],
} satisfies WorkspaceBoundaries;

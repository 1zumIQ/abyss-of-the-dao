import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    idPrefix: 'shared-auth',
    // Wiki's issuer and consumer mechanisms run on the server, except its
    // runtime configuration schemas (browser-safe) and its auth client
    // (client code).
    runtimeKind: (key) => {
      const subpath = key.slice(2);
      if (subpath === 'wiki/client') return 'client';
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
  privateAreas: [
    // What an external Auth host exchanges with its frame. Tavern scripts bundle it, so it imports no other contract.
    { id: 'shared-auth.external-auth-messages', sourceRoot: 'packages/auth/src/contracts/external-auth', runtimeKind: 'browser-safe' },
    // How both sign-in attempt stores keep and compare their secrets.
    { id: 'shared-auth.wiki-attempt-secret', sourceRoot: 'packages/auth/src/wiki/attempt-secret.ts', runtimeKind: 'server' },
    // How every reader of a signed or sealed token tells its rejection from a fault of this server.
    { id: 'shared-auth.token-rejection', sourceRoot: 'packages/auth/src/token-rejection.ts', runtimeKind: 'server' },
  ],
  allowedEdges: {
    'shared-auth.contracts': ['monitoring.failure-reference', 'shared-auth.external-auth-messages'],
    'shared-auth.consumer-subject-config': ['schema.base64', 'schema.runtime-environment', 'shared-auth.session-config'],
    'shared-auth.external-auth-host': ['shared-auth.external-auth-messages', 'embed.host'],
    'shared-auth.browser': ['crypto.ed25519', 'crypto.ed25519-keys', 'crypto.errors', 'crypto.native', 'crypto.p256', 'crypto.sha256', 'effect-kit.defect', 'effect-kit.dom', 'effect-kit.failure', 'effect-kit.failure-run', 'effect-kit.run', 'monitoring.request-failure', 'monitoring.request-lifetime', 'shared-auth.contracts', 'effect-kit.ports'],
    'shared-auth.session-server': ['shared-auth.contracts', 'shared-auth.session-config', 'shared-auth.token-rejection', 'effect-kit.ports', 'effect-kit.run'],
    'shared-auth.principal-server': ['shared-auth.contracts', 'shared-auth.session-config', 'shared-auth.session-server', 'effect-kit.ports', 'effect-kit.run'],
    'shared-auth.dpop-consumer-server': ['crypto.ed25519-keys', 'crypto.errors', 'monitoring.effect', 'monitoring.failure-facts', 'redis.server', 'shared-auth.contracts', 'shared-auth.session-config', 'shared-auth.token-rejection', 'effect-kit.ports', 'effect-kit.run'],
    'shared-auth.wiki-dpop-consumer': [
      'http.request-body',
      'redis.server',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.dpop-consumer-server',
      'shared-auth.session-config',
      'shared-auth.wiki-attempt-secret',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'shared-auth.wiki-client': ['effect-kit.react', 'i18n.react', 'shared-auth.browser', 'shared-auth.contracts', 'effect-kit.ports', 'effect-kit.run'],
    'shared-auth.wiki-session': [
      'shared-auth.contracts',
      'shared-auth.session-config',
      'shared-auth.session-server',
    ],
    'shared-auth.wiki-external-embed': [
      'http.request-body',
      'redis.server',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'shared-auth.wiki-attempt-secret',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'shared-auth.wiki-embed-session': ['shared-auth.contracts'],
    'shared-auth.wiki-config': ['shared-auth.session-config'],
    'shared-auth.wiki-discord-oauth': [
      'effect-kit.failure',
      'effect-kit.run',
      'monitoring.failure-phase',
      'shared-auth.token-rejection',
      'shared-auth.wiki-dpop-consumer',
      'shared-auth.wiki-external-embed',
      'http.request-body',
      'i18n.core',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'shared-auth.wiki-attempt-secret',
      'shared-auth.wiki-config',
      'effect-kit.ports',
      'schema.discord-avatar',
    ],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['shared-auth.browser', 'shared-auth.contracts'],
    'schema-entry-family': [
      'shared-auth.browser',
      'shared-auth.contracts',
      'shared-auth.external-auth-messages',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'shared-auth.dpop-consumer-server',
      'shared-auth.principal-server',
    ],
  },
  strictSourceRoots: ['packages/auth/src'],
} satisfies WorkspaceBoundaries;

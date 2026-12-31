import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/** Client-store implementations that App tests drive directly; they are test-support entries. */
const testSupportKeys = new Set(['./client/inert-store', './client/store']);

export default {
  packageEntries: {
    runtimeKind: (key) => {
      // Redis script constants feed the Lua source generator.
      if (key === './build') return 'build';
      if (key.startsWith('./server/')) return 'server';
      if (key === './widget') return 'widget';
      return key.startsWith('./client/') || key.startsWith('./ui') || key.startsWith('./embed') ? 'client' : 'browser-safe';
    },
    toId: 'capability-directory',
    skip: (key) => testSupportKeys.has(key),
    grouping: 'directory',
  },
  privateAreas: [
    { id: 'applause.server.redis.scripts', sourceRoot: 'packages/applause/src/server/redis/scripts', runtimeKind: 'browser-safe' },
  ],
  testSupportEntries: [
    {
      id: 'applause.test.client-store',
      entryFile: 'packages/applause/src/client/client-store.ts',
      importPath: '@daoyuan/applause/client/store',
    },
    {
      id: 'applause.test.inert-client-store',
      entryFile: 'packages/applause/src/client/inert-client-store.ts',
      importPath: '@daoyuan/applause/client/inert-store',
    },
  ],
  allowedEdges: {
    'applause.build': ['applause.server.redis.scripts'],
    'applause.client': [
      'applause.domain',
      'applause.protocol',
      'content.character.registry',
      'effect-kit.defect',
      'effect-kit.lifetime',
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'monitoring.failure-reference',
      'shared-auth.contracts',
    ],
    'applause.protocol': ['cache.live-stats', 'content.character.registry', 'applause.domain', 'embed.protocol'],
    'applause.rank-badge': ['applause.domain', 'i18n.core'],
    'applause.server': [
      'applause.application',
      'applause.domain',
      'applause.protocol',
      'cache.contracts',
      'cache.live-stats',
      'content.character.domain',
      'content.character.registry',
      'effect-kit.ports',
      'effect-kit.run',
      'schema.text',
    ],
    'applause.server.redis': [
      'applause.application',
      'applause.domain',
      'applause.server.redis.scripts',
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.failure-facts',
      'redis.server',
      'schema.versioned-envelope',
    ],
    'applause.ui': [
      'applause.client',
      'applause.domain',
      'applause.protocol',
      'applause.rank-badge',
      'content.character.domain',
      'effect-kit.defect',
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'shared-auth.contracts',
    ],
    'applause.widget': [
      'effect-kit.timer-port',
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'embed.host',
      'applause.protocol',
      'embed.protocol',
    ],
    'applause.application': ['applause.domain'],
    'applause.server.redis.scripts': ['applause.domain'],
    'applause.server.http': [
      'cache.stats-response',
      'applause.application',
      'applause.domain',
      'applause.protocol',
      'applause.server',
      'content.character.registry',
      'effect-kit.ports',
      'effect-kit.run',
      'http.request-body',
      'monitoring.failure-facts',
      'monitoring.repeated-failures',
      'monitoring.tracing',
      'shared-auth.wiki-dpop-consumer',
      'schema.text',
    ],
    'applause.embed': [
      'applause.client',
      'applause.protocol',
      'applause.ui',
      'shared-auth.wiki-client',
      'embed.protocol',
    ],
  },
  entryClosures: [
    // The CDN widget bundle loads no Effect: its timers are TimerPorts over the
    // page window. Its source graph is already held by allowedEdges; this
    // closure exists to keep the effect package out by check.
    {
      entry: 'applause.widget',
      allowedRoots: ['packages'],
      forbiddenPackages: ['effect'],
    },
  ],
  entryFamilies: {
    'schema-entry-family': [
      'applause.application',
      'applause.domain',
      'applause.protocol',
      'applause.widget',
      'applause.client',
      'applause.ui',
      'applause.server.redis.scripts',
    ],
  },
  strictSourceRoots: ['packages/applause/src'],
} satisfies WorkspaceBoundaries;

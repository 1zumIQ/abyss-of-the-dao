import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Provider clients are server capabilities; configuration parsing and Lua rendering are pure.
    runtimeKind: (key) => key === './server' ? 'server' : 'browser-safe',
    // The provider contract harness is a test-support entry.
    skip: (key) => key === './testing',
    grouping: 'file',
  },
  privateAreas: [
    { id: 'redis.testing', sourceRoot: 'packages/redis/src/testing', runtimeKind: 'build' },
  ],
  testSupportEntries: [
    {
      id: 'redis.test.provider-harness',
      entryFile: 'packages/redis/src/testing/provider-harness.ts',
      importPath: '@daoyuan/redis/testing',
    },
  ],
  allowedEdges: {
    'redis.server': ['effect-kit.ports', 'effect-kit.run', 'monitoring.effect', 'monitoring.failure-limits', 'redis.config'],
  },
  entryFamilies: {
    'schema-entry-family': ['redis.config'],
  },
  srcTopLevelRoots: ['packages/redis/src'],
  strictSourceRoots: ['packages/redis/src'],
} satisfies WorkspaceBoundaries;

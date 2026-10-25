import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    idPrefix: 'shared-auth',
    runtimeKind: (key) => {
      const subpath = key.slice(2);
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
    'shared-auth.consumer-subject-config': ['schema.runtime-environment', 'shared-auth.session-config'],
    'shared-auth.external-auth-host': ['shared-auth.contracts', 'ui.embed-parent-window'],
    'shared-auth.browser': ['monitoring.request-lifetime', 'shared-auth.contracts'],
    'shared-auth.session-server': ['shared-auth.contracts', 'shared-auth.session-config'],
    'shared-auth.principal-server': ['shared-auth.contracts', 'shared-auth.session-config', 'shared-auth.session-server'],
    'shared-auth.dpop-consumer-server': ['shared-auth.contracts', 'shared-auth.session-config'],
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

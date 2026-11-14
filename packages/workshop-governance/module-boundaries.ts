import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/workshop-governance/src';

export default {
  packageEntries: {
    // Contracts and route builders are browser-safe; access gates and
    // administration views are client code; repositories and operations run
    // on the server.
    runtimeKind: (_key, target) => /\/(?:domain|routes)\//u.test(target) ? 'browser-safe'
      : /\/ui\//u.test(target) ? 'client'
        : 'server',
    toId: 'capability-directory',
    // Administration data fixtures are test support, which only unit tests may import.
    skip: (key) => key === './administration/ui/data/AdministrationDataState'
      || key === './administration/ui/data/client',
    grouping: 'directory',
    areaRoots: [
      `${root}/access/server`,
      `${root}/access/ui`,
      `${root}/administration/domain`,
      `${root}/administration/routes`,
      `${root}/administration/server`,
      `${root}/administration/ui`,
      `${root}/identity/domain`,
      `${root}/identity/server`,
      `${root}/moderation/domain`,
      `${root}/moderation/server`,
    ],
  },
  testSupportEntries: [
    {
      id: 'workshop-governance.test.administration-data-state',
      entryFile: `${root}/administration/ui/data/AdministrationDataState.tsx`,
      importPath: '@daoyuan/workshop-governance/administration/ui/data/AdministrationDataState',
    },
    {
      id: 'workshop-governance.test.administration-data-client',
      entryFile: `${root}/administration/ui/data/client.ts`,
      importPath: '@daoyuan/workshop-governance/administration/ui/data/client',
    },
  ],
  allowedEdges: {
    'workshop-governance.administration.ui': [
      'content.wiki-dataset',
      'content.workshop-identity',
      'i18n.core',
      'i18n.react',
      'ui.badge',
      'ui.button',
      'ui.clipboard',
      'ui.field',
      'ui.input',
      'ui.mobile-shell',
      'ui.native-select',
      'ui.state-panel',
      'ui.textarea',
      'workshop-client.data',
      'workshop-client.navigation',
      'workshop-client.shell',
      'workshop-client.static-ui',
      'workshop-governance.administration.domain',
      'workshop-governance.administration.routes',
      'workshop-governance.identity.domain',
      'workshop-governance.moderation.domain',
    ],
    'workshop-governance.moderation.server': [
      'content.workshop-identity',
      'database.workshop.contract',
      'database.workshop.schema',
      'schema.canonical-json',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
      'workshop-governance.moderation.domain',
    ],
    'workshop-governance.access.server': [
      'schema.workshop-runtime-environment',
      'shared-auth.principal-server',
      'shared-auth.session-server',
      'workshop-observability.server',
    ],
    'workshop-governance.identity.server': [
      'crypto.secret',
      'database.workshop.contract',
      'database.workshop.schema',
      'database.workshop.server',
      'domain.mod-content',
      'monitoring.failure-phase',
      'schema.base64',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.principal-server',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'workshop-governance.identity.domain',
    ],
    'workshop-governance.administration.routes': [
      'domain.mod-content',
      'workshop-governance.administration.domain',
      'workshop-governance.moderation.domain',
    ],
    'workshop-governance.administration.server': [
      'workshop-observability.server',
      'card-data.manifests',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'monitoring.tracing',
      'schema.workshop-runtime-environment',
      'workshop-governance.administration.domain',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
    ],
    'workshop-governance.moderation.domain': [
      'content.workshop-identity',
      'domain.mod-content',
      'schema.versioned-envelope',
      'workshop-governance.identity.domain',
    ],
    'workshop-governance.identity.domain': [
      'content.workshop-identity',
      'domain.mod-content',
      'schema.versioned-envelope',
      'shared-auth.contracts',
    ],
    'workshop-governance.administration.domain': [
      'domain.entry-content',
      'content.versioning',
      'content.wiki-dataset',
      'content.workshop-identity',
      'domain.card-manifest',
      'schema.versioned-envelope',
    ],
    'workshop-governance.access.ui': [
      'i18n.core',
      'i18n.react',
      'ui.button',
      'ui.state-panel',
      'workshop-client.shell',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

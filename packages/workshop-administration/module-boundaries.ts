import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/workshop-administration/src';

export default {
  packageEntries: {
    // Contracts and route builders are browser-safe; management views are
    // client code; access policy, navigation and cleanup operations run on
    // the server.
    runtimeKind: (_key, target) => /\/(?:domain|routes)\//u.test(target) ? 'browser-safe'
      : /\/ui\//u.test(target) ? 'client'
        : 'server',
    toId: 'capability-directory',
    // The administration data client is test support, which only unit tests may import.
    skip: (key) => key === './ui/data/client',
    grouping: 'directory',
    areaRoots: [`${root}/domain`, `${root}/routes`, `${root}/server`, `${root}/ui`],
  },
  testSupportEntries: [
    {
      id: 'workshop-administration.test.data-client',
      entryFile: `${root}/ui/data/client.ts`,
      importPath: '@daoyuan/workshop-administration/ui/data/client',
    },
  ],
  allowedEdges: {
    'workshop-administration.ui': [
      'content.wiki-dataset.visibility',
      'content.wiki-dataset',
      'content.workshop-identity',
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'ui.app-entrance',
      'ui.badge',
      'ui.button',
      'ui.clipboard',
      'ui.dialog',
      'ui.document-link',
      'ui.dropdown-menu',
      'ui.identity-tone',
      'ui.list-controls',
      'ui.field',
      'schema.text',
      'ui.code-point-limit',
      'ui.input',
      'ui.mobile-shell',
      'ui.native-select',
      'ui.page-link',
      'ui.textarea',
      'workshop-administration.domain',
      'workshop-administration.routes',
      'workshop-client.data',
      'workshop-client.navigation',
      'workshop-client.shell',
      'workshop-client.static-ui',
      'workshop-observability.failure',
      'workshop-governance.identity.domain',
      'workshop-governance.moderation.domain',
    ],
    'workshop-administration.routes': [
      'domain.mod-content',
      'workshop-administration.domain',
      'workshop-governance.identity.domain',
      'workshop-governance.moderation.domain',
    ],
    'workshop-administration.server': [
      'card-data.manifests',
      'content.versioning',
      'content.workshop-identity',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.card-manifest',
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.tracing',
      'schema.runtime-environment',
      'schema.workshop-runtime-environment',
      'workshop-administration.domain',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
      'workshop-observability.failure',
    ],
    'workshop-administration.domain': [
      'domain.entry-content',
      'content.versioning',
      'content.wiki-dataset',
      'content.workshop-identity',
      'domain.card-manifest',
      'domain.mod-content',
      'schema.versioned-envelope',
      'workshop-governance.identity.domain',
      'workshop-governance.moderation.domain',
    ],
  },
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/workshop-governance/src';

export default {
  packageEntries: {
    // Contracts are browser-safe; policies, repositories and operations run
    // on the server. The package renders nothing.
    runtimeKind: (_key, target) => /\/domain\//u.test(target) ? 'browser-safe' : 'server',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: [
      `${root}/access/server`,
      `${root}/identity/domain`,
      `${root}/identity/server`,
      `${root}/moderation/domain`,
      `${root}/moderation/server`,
    ],
  },
  allowedEdges: {
    'workshop-governance.moderation.server': [
      'content.workshop-identity',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.entry-content.facts',
      'domain.mod-content',
      'effect-kit.ports',
      'effect-kit.run',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
      'workshop-governance.moderation.domain',
    ],
    'workshop-governance.access.server': [
      'effect-kit.ports',
      'effect-kit.run',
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
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.effect',
      'monitoring.expected-rejection',
      'monitoring.failure-phase',
      'schema.base64',
      'schema.discord-avatar',
      'schema.versioned-envelope',
      'shared-auth.contracts',
      'shared-auth.principal-server',
      'shared-auth.session-config',
      'shared-auth.session-server',
      'workshop-governance.identity.domain',
    ],
    'workshop-governance.moderation.domain': [
      'content.workshop-identity',
      'domain.mod-content',
      'schema.text',
      'schema.versioned-envelope',
      'workshop-governance.identity.domain',
    ],
    'workshop-governance.identity.domain': [
      'monitoring.expected-rejection',
      'content.workshop-identity',
      'domain.dymod',
      'domain.mod-content',
      'schema.text',
      'schema.versioned-envelope',
      'shared-auth.contracts',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/script-review/src';

export default {
  packageEntries: {
    // Attempt and report contracts and the report view model are browser-safe;
    // the report panel, analysis section and its data hooks are client code
    // over them; attempt persistence, private report storage, the analysis
    // Workflow core and the attempt Agent with its Workflow wiring run on the server.
    runtimeKind: (key) => key.startsWith('./domain') ? 'browser-safe'
      : key.startsWith('./ui/') ? 'client'
        : 'server',
    toId: 'capability-directory',
    // The script and report fixtures are test-support entries, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
    areaRoots: [`${root}/agent`, `${root}/domain`, `${root}/server`, `${root}/ui`, `${root}/workflow`],
  },
  privateAreas: [
    // The Sandbox image's Node runner, which runs the analysis tools; Workers never import it.
    { id: 'script-review.sandbox', sourceRoot: `${root}/sandbox`, runtimeKind: 'build' },
  ],
  testSupportEntries: [
    {
      id: 'script-review.test.messages',
      entryFile: 'packages/script-review/testing/messages.ts',
      importPath: '@daoyuan/script-review/testing/messages',
    },
    {
      id: 'script-review.test.replacement-originals',
      entryFile: 'packages/script-review/testing/replacement-originals.ts',
      importPath: '@daoyuan/script-review/testing/replacement-originals',
    },
    {
      id: 'script-review.test.report-fixtures',
      entryFile: 'packages/script-review/testing/report-fixtures.ts',
      importPath: '@daoyuan/script-review/testing/report-fixtures',
    },
    {
      id: 'script-review.test.script-fixtures',
      entryFile: 'packages/script-review/testing/script-fixtures.ts',
      importPath: '@daoyuan/script-review/testing/script-fixtures',
    },
  ],
  allowedEdges: {
    // The attempt Agent runs the Workflow's review turn on the shared attempt
    // Agent base, with the Agent stage's materials, tools and answer checks;
    // its analysis wiring composes the Workflow core's stages over the App's
    // attempt persistence and report store.
    'script-review.agent': [
      'agent-runtime.attempt-agent',
      // The gateway classifier's budget runs on an injected Effect runner's clock;
      // the Agent's RPC methods run their Effects through the shared ports.
      'effect-kit.ports',
      'effect-kit.run',
      'agent-runtime.model-access',
      'agent-runtime.prompt-deadline',
      'agent-runtime.sandbox',
      'agent-runtime.workspace',
      'monitoring.invocation',
      'script-review.domain',
      'script-review.server',
      'script-review.workflow',
    ],
    // Agent settings and the review SDK manifest are Script Review's own policy
    // and contract over the shared Agent settings and SDK mechanics.
    'script-review.domain': ['agent-runtime.sdk', 'agent-runtime.settings', 'domain.mod-content', 'domain.dymod'],
    'script-review.server': [
      'domain.entry-content.resource',
      'blob.workshop',
      'blob.workshop.server',
      // Unpublished package deletion schedules the report cleanup wake-up in its transaction.
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.entry-content.facts',
      // A script replacement is reviewed as its target's original with the patch applied.
      'domain.entry-content',
      'domain.entry-patch',
      'domain.submission',
      // Persistence and report storage run as Effects over Promise ports; report
      // deletes run under an Effect deadline on an injected runner's clock.
      'effect-kit.ports',
      'effect-kit.run',
      'script-review.domain',
      // Analysis views and retries are gated by the actor's Script Review capability.
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
    ],
    // Report prose goes through Release Presentation's safe Markdown, as Review's script details do.
    // The analysis section loads through the Workshop data plane and sends
    // retries through its mutation client and high-risk confirmation.
    'script-review.ui': [
      // The report names the Agent model by the shared model identity.
      'agent-runtime.settings',
      // The analysis view polls in a scoped Effect on the injected runner's clock;
      // handlers and the data client run their Effects through the shared ports.
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'release-presentation.ui',
      'script-review.domain',
      'ui.badge',
      'ui.button',
      'ui.checkbox',
      'ui.code-block',
      'ui.code-block-highlighter',
      'ui.diagnostics',
      'ui.help-hint',
      'ui.loading-icon',
      'ui.refresh-action-button',
      'ui.tooltip',
      'workshop-client.data',
      'workshop-client.shell',
      // A recorded analysis failure copies the canonical Workshop failure report.
      'workshop-observability.failure',
    ],
    'script-review.workflow': [
      // The Agent stage holds its gated conversation through the shared runner and retry schedule,
      // and names the shared sandbox command tool and workspace file tools.
      'agent-runtime.conversation',
      'agent-runtime.model-retry',
      'agent-runtime.sandbox',
      'agent-runtime.settings',
      // The Agent stage reads which upstream models answered from the shared usage record.
      'agent-runtime.usage',
      'agent-runtime.workspace',
      // Stages and the analysis core run as Effects over Promise ports and durable steps.
      'effect-kit.ports',
      'effect-kit.run',
      // Each stage step opens a Cloudflare span correlated by the attempt's identities.
      'monitoring.tracing',
      // The Tavern Helper module text that scans examine, as publishing validation reads it.
      'rules.entry',
      'script-review.domain',
      'script-review.server',
      'workshop-observability.server',
    ],
    'script-review.sandbox': ['script-review.workflow'],
  },
  entryFamilies: {
    // The Workflow core's runner protocol is a current-only versioned Envelope.
    'schema-entry-family': ['script-review.domain', 'script-review.server', 'script-review.workflow'],
  },
  // Analysis is advisory evidence beside human Review and never executes releases.
  forbiddenImports: {
    workspace: ['@daoyuan/publication', '@daoyuan/review', '@daoyuan/tavern-runtime'],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Settings policy and the SDK contract are plain schemas a settings view
    // can show in the browser; publication runs in an operator's tooling; the
    // attempt Agent base, model adapter, published SDK reads, conversation
    // runner, prompt deadline, retry schedule, sandbox and workspace contracts
    // run on the server, in a task's Workflow and Agent, as does the usage record.
    runtimeKind: (key) => key === './settings' || key === './sdk' ? 'browser-safe'
      : key === './sdk-publication' ? 'build'
        : 'server',
    // The Agents SDK and Workflows shells and attempt Agent doubles are test-support
    // entries, which only tests and their configurations use.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  privateAreas: [
    { id: 'agent-runtime.code-mode', sourceRoot: 'packages/agent-runtime/src/code-mode.ts', runtimeKind: 'server' },
    { id: 'agent-runtime.documents', sourceRoot: 'packages/agent-runtime/src/documents.ts', runtimeKind: 'server' },
  ],
  testSupportEntries: [
    {
      id: 'agent-runtime.test.agents-sdk',
      entryFile: 'packages/agent-runtime/testing/agents-sdk.ts',
      importPath: '@daoyuan/agent-runtime/testing/agents-sdk',
    },
    {
      id: 'agent-runtime.test.cloudflare-workflows',
      entryFile: 'packages/agent-runtime/testing/cloudflare-workflows.ts',
      importPath: '@daoyuan/agent-runtime/testing/cloudflare-workflows',
    },
    {
      id: 'agent-runtime.test.attempt-agent',
      entryFile: 'packages/agent-runtime/testing/attempt-agent.ts',
      importPath: '@daoyuan/agent-runtime/testing/attempt-agent',
    },
  ],
  allowedEdges: {
    'agent-runtime.code-mode': ['agent-runtime.sandbox', 'agent-runtime.workspace', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.documents': ['agent-runtime.sandbox', 'agent-runtime.workspace', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.attempt-agent': [
      'agent-runtime.code-mode',
      'agent-runtime.conversation',
      'agent-runtime.documents',
      'agent-runtime.model',
      'agent-runtime.model-access',
      'agent-runtime.model-retry',
      'agent-runtime.published-sdk',
      'agent-runtime.sandbox',
      'agent-runtime.sdk',
      'agent-runtime.settings',
      'agent-runtime.usage',
      'agent-runtime.workspace',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'agent-runtime.conversation': ['agent-runtime.model-retry', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.model': ['agent-runtime.model-access', 'agent-runtime.settings', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.model-access': ['agent-runtime.settings', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.prompt-deadline': ['agent-runtime.conversation', 'agent-runtime.model-retry', 'effect-kit.failure-run', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.published-sdk': ['agent-runtime.sdk', 'agent-runtime.workspace', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.sandbox': ['agent-runtime.sdk'],
    'agent-runtime.sdk-publication': ['agent-runtime.sdk', 'effect-kit.ports', 'effect-kit.run'],
    'agent-runtime.settings': ['agent-runtime.sdk'],
  },
  strictSourceRoots: ['packages/agent-runtime/src'],
} satisfies WorkspaceBoundaries;

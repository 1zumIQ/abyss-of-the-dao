import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Settings policy and the SDK contract are plain schemas a settings view
    // can show in the browser; publication runs in an operator's tooling; the
    // conversation runner, retry schedule, sandbox and workspace contracts run
    // on the server, in a task's Workflow and Agent.
    runtimeKind: (key) => key === './settings' || key === './sdk' ? 'browser-safe'
      : key === './sdk-publication' ? 'build'
        : 'server',
    grouping: 'file',
  },
  allowedEdges: {
    'agent-runtime.conversation': ['agent-runtime.model-retry'],
    'agent-runtime.sandbox': ['agent-runtime.sdk'],
    'agent-runtime.sdk-publication': ['agent-runtime.sdk'],
    'agent-runtime.settings': ['agent-runtime.sdk'],
  },
  srcTopLevelRoots: ['packages/agent-runtime/src'],
  strictSourceRoots: ['packages/agent-runtime/src'],
} satisfies WorkspaceBoundaries;

import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/script-review/src';

export default {
  packageEntries: {
    // Attempt and report contracts stay browser-safe for report presentation;
    // attempt persistence, private report storage and the analysis Workflow
    // core run on the server.
    runtimeKind: (key) => key.startsWith('./domain') ? 'browser-safe' : 'server',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: [`${root}/domain`, `${root}/server`, `${root}/workflow`],
  },
  allowedEdges: {
    'script-review.domain': ['domain.mod-content'],
    'script-review.server': [
      'blob.workshop',
      'blob.workshop.server',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.entry-content.facts',
      'domain.submission',
      'script-review.domain',
      'workflow-dispatch',
    ],
    'script-review.workflow': [
      'script-review.domain',
      'script-review.server',
      'workshop-observability.server',
    ],
  },
  entryFamilies: {
    'schema-entry-family': ['script-review.domain', 'script-review.server'],
  },
  // Analysis is advisory evidence beside human Review and never executes releases.
  forbiddenImports: {
    workspace: ['@daoyuan/publication', '@daoyuan/review', '@daoyuan/tavern-runtime'],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;

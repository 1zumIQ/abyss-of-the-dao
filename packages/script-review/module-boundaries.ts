import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/script-review/src';

export default {
  packageEntries: {
    // Attempt and report contracts stay browser-safe for report presentation;
    // attempt persistence, private report storage and the analysis Workflow
    // core run on the server.
    runtimeKind: (key) => key.startsWith('./domain') ? 'browser-safe' : 'server',
    toId: 'capability-directory',
    // The script fixture corpus is a test-support entry, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
    areaRoots: [`${root}/domain`, `${root}/server`, `${root}/workflow`],
  },
  privateAreas: [
    // The Sandbox image's Node runner, which runs the analysis tools; Workers never import it.
    { id: 'script-review.sandbox', sourceRoot: `${root}/sandbox`, runtimeKind: 'build' },
  ],
  testSupportEntries: [
    {
      id: 'script-review.test.script-fixtures',
      entryFile: 'packages/script-review/testing/script-fixtures.ts',
      importPath: '@daoyuan/script-review/testing/script-fixtures',
    },
  ],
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

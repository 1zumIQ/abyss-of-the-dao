import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/script-review/src/domain/analysis-view.ts': 'script review analysis view v1',
    'packages/script-review/src/domain/attempt.ts': 'script review failure and workflow input v1',
    'packages/script-review/src/domain/references.ts': 'script review SDK publication manifest v1',
    'packages/script-review/src/domain/report.ts': 'script review report v1',
  },
} satisfies WorkspaceFrozenFixtures;

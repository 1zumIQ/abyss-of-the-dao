import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // The operation worker imports every implementation, and the supervisor
  // test's fixture operations and declarations, by module path.
  entry: ['src/domains/**/*.ts', 'src/kernel/testing/**/*.ts'],
} satisfies WorkspaceKnipConfig;

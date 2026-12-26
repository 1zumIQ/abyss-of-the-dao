import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Programs that are started by hand, and the pages that they open in a browser.
  entry: ['testing/stage/{page,stage}.ts', 'tooling/kun/poses.ts', 'tooling/dragon/fire/{bake,solver}.ts'],
  // Whoever makes a film has it installed; see tooling/README.md.
  ignoreBinaries: ['ffmpeg'],
} satisfies WorkspaceKnipConfig;

import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Programs that are started by hand, and the pages that they open in a browser.
  entry: ['testing/stage/{page,stage}.ts', 'tooling/kun/leap.ts', 'tooling/dragon/fire/{bake,solver}.ts', 'tooling/deer/known.ts', 'tooling/deer/dust/{clouds,bake}.ts'],
  // Whoever makes a film has it installed; see tooling/README.md.
  ignoreBinaries: ['ffmpeg'],
} satisfies WorkspaceKnipConfig;

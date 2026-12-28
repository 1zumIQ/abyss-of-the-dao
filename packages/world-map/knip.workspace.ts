import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Programs that are started by hand, and the modules that they have at work in a browser.
  entry: ['testing/stage/{page,stage}.ts', 'tooling/kit/{draw,facts}.ts', 'tooling/dragon/fire/{bake,solver}.ts', 'tooling/kit/clouds/{bake,clouds}.ts', 'tooling/kun/water/{bake,studio}.ts'],
  // Whoever makes a film has it installed; see tooling/README.md.
  ignoreBinaries: ['ffmpeg'],
} satisfies WorkspaceKnipConfig;

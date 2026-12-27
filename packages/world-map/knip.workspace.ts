import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Programs that are started by hand, and the modules that they have at work in a browser.
  entry: [
    'testing/stage/{page,stage}.ts', 'tooling/kit/{draw,facts}.ts', 'tooling/map/maps/{ghost-sheet,ghosts}.ts',
    'tooling/dragon/fire/{bake,solver}.ts', 'tooling/deer/dust/{bake,clouds}.ts', 'tooling/kun/water/{bake,studio}.ts',
    'tooling/monk/{draw,ink,register}.ts', 'tooling/moons/paint.ts',
    'tooling/market/{sheet,tree/paint}.ts',
  ],
  // Installed with the tools for making films and sheets in tooling/README.md.
  ignoreBinaries: ['ffmpeg', 'avifenc'],
} satisfies WorkspaceKnipConfig;

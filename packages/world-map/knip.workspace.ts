import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Programs that are started by hand, and the modules that they have at work in a browser.
  entry: [
    'e2e/fixtures/bitmaps/page.ts', 'testing/stage/{page,stage}.ts', 'testing/stage/preview/main.tsx', 'tooling/kit/{draw,facts}.ts', 'tooling/map/maps/{ghost-sheet,ghosts}.ts',
    'tooling/dragon/fire/{bake,solver}.ts', 'tooling/kit/clouds/{bake,clouds}.ts',
    'tooling/kun/water/{bake,studio}.ts', 'tooling/monk/{draw,ink,register}.ts', 'tooling/moons/paint.ts',
    'tooling/tenth/paint.ts', 'tooling/rabbit/{draw,ink}.ts', 'tooling/shed/paint.ts', 'tooling/falls/paint.ts',
    'tooling/hundred/paint.ts', 'tooling/bargain/{draw,ink}.ts', 'tooling/bottle/paint.ts',
    'tooling/feather/paint.ts', 'tooling/ape/{draw,ink}.ts', 'tooling/desk/{paint,hand}.ts',
    'tooling/market/{sheet,tree/paint}.ts', 'tooling/wedding/{draw,sheet}.ts', 'tooling/fox/sheet.ts',
    'tooling/peak/paint.ts', 'tooling/ginseng/{draw,ink}.ts', 'tooling/gourd/layout.ts',
  ],
  // Installed with the tools for making films and sheets in tooling/README.md.
  ignoreBinaries: ['ffmpeg', 'avifenc'],
} satisfies WorkspaceKnipConfig;

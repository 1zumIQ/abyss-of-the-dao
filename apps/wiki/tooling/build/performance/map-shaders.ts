import type { Plugin } from 'vite';

/** Where the world map keeps its shaders: as text in its modules, which no minifier looks into. */
const SHADERS = /\/packages\/world-map\/src\/ui\/render\/(?:shaders|webgpu)\//;

/** Takes the comments and the indents out of the world map's shaders, which readers would load for nothing. Every line stays where it is, so source maps hold. */
export const plainMapShaders = () => ({
  name: 'wiki-plain-map-shaders',
  apply: 'build',
  enforce: 'pre',
  transform: {
    filter: { id: SHADERS },
    handler: (code: string) => ({
      code: code.replace(/\/\*\*[\s\S]*?\*\//g, (comment) => comment.replace(/.+/g, '')).replace(/(?<=^|\s)\/\/ .*$/gm, '').replace(/^[ \t]+|[ \t]+$/gm, ''),
      map: null,
    }),
  },
}) satisfies Plugin;

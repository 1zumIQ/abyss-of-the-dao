import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'vite';
import { describe, expect, it } from 'vitest';

import { catalogServerChunkName } from './server-data-chunks';

describe('server catalog chunks', () => {
  it('groups record imports by version and kind while keeping indexes separate', async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'wiki-catalog-chunks-')));
    try {
      const inputs = {
        first: 'v54/characters/1.json',
        second: 'v54/characters/2.json',
        newer: 'v55/characters/1.json',
        lore: 'v54/lore/1.json',
        index: 'v54/lore/index.json',
      };
      for (const [name, file] of Object.entries(inputs)) {
        const target = path.join(root, 'packages/data/generated/catalog', file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, JSON.stringify({ name }));
      }
      const entry = path.join(root, 'entry.js');
      await writeFile(entry, Object.entries(inputs).map(([name, file]) => (
        `export const ${name} = () => import('./packages/data/generated/catalog/${file}').then(module => module.default);`
      )).join('\n'));
      const result = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        build: {
          ssr: entry,
          outDir: path.join(root, 'dist'),
          minify: false,
          rolldownOptions: {
            output: {
              entryFileNames: 'entry.mjs',
              chunkFileNames: '[name]-[hash].mjs',
              codeSplitting: { groups: [{ name: catalogServerChunkName }] },
            },
          },
        },
      });
      if (Array.isArray(result) || !('output' in result)) throw new Error('Expected a server bundle');
      const chunkFor = (file: string) => result.output.find((chunk) => (
        chunk.type === 'chunk'
        && Object.keys(chunk.modules).includes(path.join(root, 'packages/data/generated/catalog', file))
      ));
      const first = chunkFor(inputs.first);
      expect(first).toMatchObject({ type: 'chunk' });
      expect(chunkFor(inputs.second)).toBe(first);
      for (const file of [inputs.newer, inputs.lore, inputs.index]) {
        expect(chunkFor(file)).toMatchObject({ type: 'chunk' });
        expect(chunkFor(file)).not.toBe(first);
      }
      expect(chunkFor(inputs.index)).not.toBe(chunkFor(inputs.lore));
      const loaders = await import(pathToFileURL(path.join(root, 'dist/entry.mjs')).href);
      for (const name of Object.keys(inputs)) expect(await loaders[name]()).toEqual({ name });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

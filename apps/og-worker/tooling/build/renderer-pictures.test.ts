import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as Effect from 'effect/Effect';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { createOgRenderer, OG_SERIF_FONT, type OgCard, type OgImageResponse, type OgPicture } from '@daoyuan/sharing/og';

import { serveOgImage, type OgServer } from '../../src/serve';
import { prepareRenderer } from './prepare-renderer';

let directory: string;
let rendererFor: (file: Buffer) => OgServer['render'];

/** Loads the renderer the Worker bundles; Node compiles the binaries that Wrangler would import as modules. */
beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'og-pictures-'));
  prepareRenderer(directory);
  const entry = join(directory, 'index.mjs');
  writeFileSync(entry, `import { readFileSync } from 'node:fs';\n${readFileSync(join(directory, 'index.js'), 'utf8').replaceAll(
    /^import (\w+) from "(\.\/[^"?]+\.wasm)(?:\?module)?";$/gmu,
    'const $1 = new WebAssembly.Module(readFileSync(new URL("$2", import.meta.url)));',
  ).replace(/^\/\/# sourceMappingURL=.*$/mu, '')}`);
  const { ImageResponse } = await import(/* @vite-ignore */ pathToFileURL(entry).href) as { ImageResponse: OgImageResponse };
  const font = readFileSync(fileURLToPath(import.meta.resolve('@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-700-normal.woff')));
  const logo = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toBuffer();
  rendererFor = (file) => createOgRenderer({
    ImageResponse,
    logo: `data:image/png;base64,${logo.toString('base64')}`,
    loadFonts: () => Effect.succeed([{ name: OG_SERIF_FONT, data: Uint8Array.from(font).buffer, weight: 700, style: 'normal' }]),
    loadPicture: () => Effect.succeed(Uint8Array.from(file).buffer),
  });
});
afterAll(() => { rmSync(directory, { recursive: true, force: true }); });

async function render(card: OgCard, file: Buffer): Promise<Buffer> {
  return Buffer.from(await runPromise(rendererFor(file)(card, 'en')));
}

/** A blue picture with a red square in its middle, which any stretching turns into an oblong. */
function pictureFile(width: number, height: number): Promise<Buffer> {
  const mark = { create: { width: 40, height: 40, channels: 3 as const, background: '#f00' } };
  return sharp({ create: { width, height, channels: 3, background: '#00f' } })
    .composite([{ input: mark, left: (width - 40) / 2, top: (height - 40) / 2 }]).png().toBuffer();
}

/** The width and height of the red area of an image. */
async function markSize(png: Buffer): Promise<{ width: number; height: number }> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const xs: number[] = [];
  const ys: number[] = [];
  for (let index = 0; index < data.length; index += 3) {
    if (data[index]! < 200 || data[index + 1]! > 60 || data[index + 2]! > 60) continue;
    xs.push((index / 3) % info.width);
    ys.push(Math.floor(index / 3 / info.width));
  }
  const span = (values: readonly number[]) => values.reduce((most, value) => Math.max(most, value), -1) - values.reduce((least, value) => Math.min(least, value), Infinity) + 1;
  return { width: span(xs), height: span(ys) };
}

const cards: Record<string, (picture: OgPicture) => OgCard> = {
  character: (picture) => ({ kind: 'character', name: 'Ann', realm: null, places: [], words: null, picture }),
  excerpt: (picture) => ({
    kind: 'excerpt', name: 'Ann', facts: [], message: null, picture, excerpt: { before: '', selected: 'text', after: '' },
  }),
  work: (picture) => ({ kind: 'work', brand: 'workshop', badge: 'mod', facts: [], title: 'Ann', words: null, publisher: null, picture }),
};
const SIZES = [[600, 400], [400, 600]] as const;

describe.each(Object.entries(cards))('the picture of a %s card', (_kind, cardOf) => {
  it.each(SIZES.flatMap((file) => SIZES.map((stated) => ({ file, stated }))))(
    'keeps its proportions when a $file file is stated as $stated',
    async ({ file: [width, height], stated }) => {
      const picture = { src: 'https://assets.example/picture', width: stated[0]!, height: stated[1]! };
      const mark = await markSize(await render(cardOf(picture), await pictureFile(width!, height!)));

      expect(Math.abs(mark.width - mark.height), JSON.stringify(mark)).toBeLessThanOrEqual(2);
      expect(mark.width).toBeGreaterThan(30);
    },
  );
});

it('fails the image rather than guess the proportions of a file it cannot read', async () => {
  const card = cards.work!({ src: 'https://assets.example/picture', width: 1600, height: 900 });

  await expect(render(card, Buffer.from('not a picture'))).rejects.toThrow();
});

// Each emoji starts cold in the same renderer isolate.
it.each([
  { emoji: '🌙', status: 503, body: 'Unavailable' },
  { emoji: '🌵', status: 200, body: '<html><svg></svg>Unavailable</html>' },
  { emoji: '🍓', status: 200, body: '<svg viewBox="0 0 36 36"><path/>' },
])('serves a missing $emoji uncached and keeps the recovered image', async ({ emoji, status, body }) => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  onTestFinished(() => { log.mockRestore(); vi.unstubAllGlobals(); });
  let available = false;
  vi.stubGlobal('fetch', async () => available
    ? new Response('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" fill="red"/></svg>')
    : new Response(body, { status }));
  const card: OgCard = { kind: 'character', name: `Ann ${emoji}`, realm: null, places: [], words: null, picture: null };
  const writes: Promise<unknown>[] = [];
  const stored = new Map<string, Response>();
  const server: OgServer = {
    limiter: { limit: async () => ({ success: true }) },
    resolve: () => Effect.succeed({ kind: 'card', card, locale: 'en' }),
    render: rendererFor(Buffer.alloc(0)),
    cache: {
      match: async (key) => stored.get(String(key))?.clone(),
      put: async (key, response) => { stored.set(String(key), response); },
    },
    revision: 'test',
    waitUntil: (write) => { writes.push(write); },
  };
  const ask = async () => {
    const response = await runPromise(serveOgImage(new Request('https://site.example/api/og'), server));
    await Promise.all(writes);
    return response;
  };
  const missing = await ask();
  expect([missing.status, missing.headers.get('Cache-Control'), missing.headers.get('ETag')]).toEqual([200, 'no-store', null]);
  expect(stored.size).toBe(0);

  available = true;
  const recovered = await ask();
  expect((await markSize(Buffer.from(await recovered.arrayBuffer()))).width).toBeGreaterThan(0);
  expect(recovered.headers.get('ETag')).toBeTruthy();
  expect(stored.size).toBe(1);
});

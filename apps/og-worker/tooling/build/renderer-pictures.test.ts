import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as Effect from 'effect/Effect';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { createOgRenderer, OG_SERIF_FONT, type OgCard, type OgImageResponse, type OgPicture } from '@daoyuan/sharing/og';

import { prepareRenderer } from './prepare-renderer';

let directory: string;
let render: (card: OgCard, file: Buffer) => Promise<Buffer>;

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
  render = async (card, file) => Buffer.from(await runPromise(createOgRenderer({
    ImageResponse,
    logo: `data:image/png;base64,${logo.toString('base64')}`,
    loadFonts: () => Effect.succeed([{ name: OG_SERIF_FONT, data: Uint8Array.from(font).buffer, weight: 700, style: 'normal' }]),
    loadPicture: () => Effect.succeed(Uint8Array.from(file).buffer),
  })(card, 'en')));
});
afterAll(() => { rmSync(directory, { recursive: true, force: true }); });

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

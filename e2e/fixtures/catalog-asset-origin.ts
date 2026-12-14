import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

import { CATALOG_ASSET_ORIGIN_PORT, CATALOG_ASSET_ORIGIN_READY_PATH } from './catalog-asset-origin-address';

/*
 * The asset origin the browser suite's Wiki projects catalog images through.
 * Without it the development Wiki fetches every portrait from the production
 * CDN, so a lost connection fails whichever test waits on that image. Each
 * catalog image is answered with a generated stand-in of its recorded size, so
 * layout, paint and loading stay real and no request leaves the machine.
 */

const catalogDirectory = fileURLToPath(new URL('../../packages/data/generated/catalog/', import.meta.url));
const CELL_PX = 48;

type ImageSize = Readonly<{ width: number; height: number }>;

/** Every image the generated catalog names, by the path it is projected at. */
async function indexCatalogImages(): Promise<ReadonlyMap<string, ImageSize>> {
  const sizes = new Map<string, ImageSize>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const record = value as Record<string, unknown>;
    if (typeof record.url === 'string' && typeof record.width === 'number' && typeof record.height === 'number') {
      sizes.set(new URL(record.url).pathname, { width: record.width, height: record.height });
    }
    Object.values(record).forEach(visit);
  };
  const files = (await readdir(catalogDirectory, { recursive: true }))
    .filter((file) => file.endsWith('.json'));
  await Promise.all(files.map(async (file) => {
    visit(JSON.parse(await readFile(join(catalogDirectory, file), 'utf8')));
  }));
  if (sizes.size === 0) throw new Error(`No catalog images found under ${catalogDirectory}`);
  return sizes;
}

/**
 * An opaque checkerboard in two colours derived from the path: distinct images
 * stay distinguishable, and every pixel differs from a flat page background.
 */
function standInImage(path: string, { width, height }: ImageSize): Promise<Buffer> {
  const digest = createHash('sha256').update(path).digest();
  const light = [96 + (digest[0]! % 160), 96 + (digest[1]! % 160), 96 + (digest[2]! % 160)];
  const dark = light.map((channel) => channel - 80);
  // A burst of cold thumbnails shares this server. Compute the two distinct
  // scanlines once so per-pixel work doesn't block the next request.
  const even = Buffer.alloc(width * 3);
  const odd = Buffer.alloc(width * 3);
  for (let x = 0; x < width; x += 1) {
    const startsLight = Math.floor(x / CELL_PX) % 2 === 0;
    even.set(startsLight ? light : dark, x * 3);
    odd.set(startsLight ? dark : light, x * 3);
  }
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    pixels.set(Math.floor(y / CELL_PX) % 2 === 0 ? even : odd, y * width * 3);
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).webp({ quality: 80 }).toBuffer();
}

export type CatalogAssetOrigin = Readonly<{ origin: string; close(): Promise<void> }>;

export async function startCatalogAssetOrigin(
  { port = CATALOG_ASSET_ORIGIN_PORT }: Readonly<{ port?: number }> = {},
): Promise<CatalogAssetOrigin> {
  const sizes = await indexCatalogImages();
  const encoded = new Map<string, Promise<Buffer>>();
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://fixture.invalid');
    if (pathname === CATALOG_ASSET_ORIGIN_READY_PATH) {
      response.writeHead(200, { 'Content-Type': 'text/plain' }).end(`${sizes.size} images`);
      return;
    }
    const size = sizes.get(pathname);
    if (!size || (request.method !== 'GET' && request.method !== 'HEAD')) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not a catalog image');
      return;
    }
    let image = encoded.get(pathname);
    if (!image) {
      image = standInImage(pathname, size);
      encoded.set(pathname, image);
    }
    image.then((body) => {
      response.writeHead(200, {
        'Content-Type': 'image/webp',
        'Content-Length': body.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    }, (error: unknown) => {
      response.writeHead(500, { 'Content-Type': 'text/plain' }).end(String(error));
    });
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', resolveListen);
  });
  const { port: boundPort } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${boundPort}`,
    close: () => new Promise((resolveClose) => { server.close(() => resolveClose()); }),
  };
}

// Playwright's web server for the browser suite.
// Usage: pnpm exec tsx e2e/fixtures/catalog-asset-origin.ts
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = await startCatalogAssetOrigin();
  console.log(server.origin);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { void server.close(); });
  }
}

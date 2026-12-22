import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import {
  buildReleaseImageOgBlobPathname,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';
import { MANAGED_IMAGE_OG_PROFILE } from '@daoyuan/content/images';

import {
  prepareReleaseImageOg,
  readJpegSize,
  type ReleaseImageOgDeriver,
  type ReleaseImageOgSource,
} from './release-image-og';

type Stored = Readonly<{ bytes: Buffer; contentType: string }>;

function publicStore(objects: Map<string, Stored>) {
  const metadata = (pathname: string, object: Stored) => ({
    pathname,
    url: `https://objects.example/${pathname}`,
    downloadUrl: `https://objects.example/${pathname}?download=1`,
    contentType: object.contentType,
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: 'etag',
    size: object.bytes.byteLength,
    uploadedAt: new Date(0),
  });
  return {
    head: vi.fn(async (pathname: string) => {
      const object = objects.get(pathname);
      return object ? metadata(pathname, object) : null;
    }),
    get: vi.fn(async (pathname: string) => {
      const object = objects.get(pathname);
      if (!object) return null;
      return {
        metadata: metadata(pathname, object),
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(object.bytes);
            controller.close();
          },
        }),
      };
    }),
    put: vi.fn(async (input: { pathname: string; body: unknown; contentType: string }) => {
      if (objects.has(input.pathname)) throw new WorkshopBlobPreconditionFailedError();
      const object = { bytes: input.body as Buffer, contentType: input.contentType };
      objects.set(input.pathname, object);
      const { pathname, url, downloadUrl, contentType, contentDisposition, etag } = metadata(input.pathname, object);
      return { pathname, url, downloadUrl, contentType, contentDisposition, etag };
    }),
  };
}

/** The shared profile as `sharp` executes it, standing in for the Images binding. */
const sharpDeriver: ReleaseImageOgDeriver = async (source, size) => sharp(source)
  .resize({ width: size.width, height: size.height, fit: 'cover' })
  .jpeg({ quality: MANAGED_IMAGE_OG_PROFILE.quality })
  .toBuffer();

const packageRecordId = '0190a8a0-0000-7000-8000-000000000001';

/** Current releases publish package-shared images; earlier ones stay release-keyed. */
type ImageLayout = 'package' | 'release';

async function publishedImage(width: number, height: number, layout: ImageLayout = 'package') {
  const bytes = await sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 40, b: 90 } },
  }).webp({ lossless: true }).toBuffer();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const pathname = layout === 'package'
    ? buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId, sha256 })
    : buildWorkshopDymodReleaseAssetPathnameV1({ packageRecordId, version: '1.0.0', sha256 });
  const image: ReleaseImageOgSource = { pathname, byteLength: bytes.byteLength, width, height };
  return { bytes, sha256, image, objects: new Map<string, Stored>([[pathname, { bytes, contentType: 'image/webp' }]]) };
}

describe('prepareReleaseImageOg', () => {
  it.each([
    ['package-shared', 'package', (sha256: string) => `packages/${packageRecordId}/assets/${sha256}`],
    ['release-keyed', 'release', (sha256: string) => `packages/${packageRecordId}/releases/1.0.0/assets/${sha256}`],
  ] as const)('stores a JPEG of the profile size beside a %s published image', async (_name, layout, stem) => {
    const { image, objects, sha256 } = await publishedImage(300, 450, layout);
    const store = publicStore(objects);
    expect(image.pathname).toBe(`${stem(sha256)}.webp`);

    await expect(prepareReleaseImageOg({ publicStore: store, image, derive: sharpDeriver })).resolves.toBe('created');

    const og = objects.get(`${stem(sha256)}.og-512w-q88.jpg`)!;
    expect(buildReleaseImageOgBlobPathname(image.pathname)).toBe(`${stem(sha256)}.og-512w-q88.jpg`);
    expect(og.contentType).toBe('image/jpeg');
    expect(readJpegSize(og.bytes)).toEqual({ width: 512, height: 768 });
  });

  it('reuses an existing derivative without reading the image', async () => {
    const { image, objects } = await publishedImage(64, 64);
    const store = publicStore(objects);
    const derive = vi.fn(sharpDeriver);
    await prepareReleaseImageOg({ publicStore: store, image, derive });
    store.get.mockClear();

    await expect(prepareReleaseImageOg({ publicStore: store, image, derive })).resolves.toBe('reused');
    expect(derive).toHaveBeenCalledTimes(1);
    expect(store.get).not.toHaveBeenCalled();
  });

  it('accepts the object of a concurrent preparation that wrote first', async () => {
    const { image, objects } = await publishedImage(64, 64);
    const store = publicStore(objects);
    const racing: ReleaseImageOgDeriver = async (source, size, options) => {
      const bytes = await sharpDeriver(source, size, options);
      objects.set(buildReleaseImageOgBlobPathname(image.pathname), { bytes: Buffer.from(bytes), contentType: 'image/jpeg' });
      return bytes;
    };
    await expect(prepareReleaseImageOg({ publicStore: store, image, derive: racing })).resolves.toBe('reused');
  });

  it.each(['package', 'release'] as const)('refuses %s-keyed published bytes that do not match their content identity', async (layout) => {
    const { image, objects, bytes } = await publishedImage(64, 64, layout);
    objects.set(image.pathname, { bytes: Buffer.concat([bytes.subarray(0, -1), Buffer.from([bytes.at(-1)! ^ 0xff])]), contentType: 'image/webp' });
    await expect(prepareReleaseImageOg({ publicStore: publicStore(objects), image, derive: sharpDeriver }))
      .rejects.toMatchObject({ code: 'SOURCE_MISMATCH' });
    objects.delete(image.pathname);
    await expect(prepareReleaseImageOg({ publicStore: publicStore(objects), image, derive: sharpDeriver }))
      .rejects.toMatchObject({ code: 'SOURCE_MISSING' });
  });

  it.each([
    ['shorter', (bytes: Buffer) => bytes.subarray(0, -1)],
    ['longer', (bytes: Buffer) => Buffer.concat([bytes, Buffer.from([0])])],
  ])('refuses a published image %s than its recorded size', async (_label, resize) => {
    const { image, objects, bytes } = await publishedImage(64, 64);
    objects.set(image.pathname, { bytes: resize(bytes), contentType: 'image/webp' });
    await expect(prepareReleaseImageOg({ publicStore: publicStore(objects), image, derive: sharpDeriver }))
      .rejects.toMatchObject({ code: 'SOURCE_MISMATCH' });
  });

  it('keeps a failed transfer as the store raised it', async () => {
    const { image, objects } = await publishedImage(64, 64);
    const store = publicStore(objects);
    const disconnected = new Error('transfer interrupted');
    store.get.mockResolvedValueOnce({
      ...(await store.get(image.pathname as never))!,
      stream: new ReadableStream<Uint8Array>({ start(controller) { controller.error(disconnected); } }),
    });
    await expect(prepareReleaseImageOg({ publicStore: store, image, derive: sharpDeriver })).rejects.toBe(disconnected);
  });

  it('stores nothing when the executor returns another size or format', async () => {
    const { image, objects } = await publishedImage(64, 64);
    const store = publicStore(objects);
    const wrongSize: ReleaseImageOgDeriver = (source) => sharp(source).resize({ width: 256 }).jpeg().toBuffer();
    const wrongFormat: ReleaseImageOgDeriver = (source) => sharp(source).resize({ width: 512 }).png().toBuffer();
    for (const derive of [wrongSize, wrongFormat]) {
      await expect(prepareReleaseImageOg({ publicStore: store, image, derive }))
        .rejects.toMatchObject({ code: 'DERIVATIVE_INVALID' });
    }
    expect(store.put).not.toHaveBeenCalled();
  });

  it.each([
    `packages/${packageRecordId}/drafts/${'a'.repeat(64)}.webp`,
    `packages/${packageRecordId}/assets/${'a'.repeat(64)}.og-512w-q88.jpg`,
    `packages/${packageRecordId}/assets/${'A'.repeat(64)}.webp`,
    `packages/${packageRecordId}/assets/extra/${'a'.repeat(64)}.webp`,
  ])('touches no object for a pathname that is not a published image: %s', async (pathname) => {
    const store = publicStore(new Map());
    await expect(prepareReleaseImageOg({
      publicStore: store,
      image: { pathname, byteLength: 1, width: 64, height: 64 },
      derive: sharpDeriver,
    })).rejects.toThrow();
    expect(store.head).not.toHaveBeenCalled();
    expect(store.get).not.toHaveBeenCalled();
    expect(store.put).not.toHaveBeenCalled();
  });
});

describe('readJpegSize', () => {
  it('reads baseline and progressive frames and rejects other bytes', async () => {
    const base = sharp({ create: { width: 37, height: 91, channels: 3, background: '#123456' } });
    expect(readJpegSize(await base.clone().jpeg().toBuffer())).toEqual({ width: 37, height: 91 });
    expect(readJpegSize(await base.clone().jpeg({ progressive: true }).toBuffer())).toEqual({ width: 37, height: 91 });
    expect(readJpegSize(await base.clone().png().toBuffer())).toBeNull();
    expect(readJpegSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

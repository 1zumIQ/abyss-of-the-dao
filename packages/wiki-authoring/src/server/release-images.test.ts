import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type { ReleaseImageOgDeriver } from '@daoyuan/assets/server/release-image-og';
import { managedImageSchema } from '@daoyuan/content/images';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';

import { prepareWikiReleaseImages } from './release-images';

const baseUrl = 'https://objects.example/';

/** A JPEG that is only its frame header: enough for the size check. */
const frameOnlyJpeg: ReleaseImageOgDeriver = async (_source, { width, height }) => Uint8Array.of(
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
  height >> 8, height & 0xff, width >> 8, width & 0xff,
  0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
);

function release(imageCount: number) {
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();
  const assets: Record<string, unknown> = {};
  const urls: string[] = [];
  for (let index = 0; index < imageCount; index += 1) {
    const bytes = Buffer.from(`image ${index}`);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = `packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/assets/${sha256}.webp`;
    objects.set(pathname, { bytes, contentType: 'image/webp' });
    urls.push(`${baseUrl}${pathname}`);
    assets[`asset-${index}`] = {
      pathname, sha256, byteLength: bytes.byteLength, width: 800, height: 1_200,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    };
  }
  const image = (url: string, theme: string) => ({ url, theme, tags: [] });
  const document = {
    assets,
    entries: {
      hero: { type: 'character', content: { images: [image(urls[0]!, '战斗'), image('https://elsewhere.example/a.png', 'default')] } },
      atlas: { type: 'worldbook', content: { images: urls.map((url) => image(url, 'map')) } },
      script: { type: 'script', content: {} },
    },
  } as unknown as ReleaseDocument;
  const metadata = (pathname: string) => {
    const object = objects.get(pathname);
    return object ? { contentType: object.contentType, size: object.bytes.byteLength } : null;
  };
  const publicStore = {
    head: vi.fn(async (pathname: string) => metadata(pathname)),
    get: vi.fn(async (pathname: string) => {
      const object = objects.get(pathname);
      return object ? { metadata: metadata(pathname), stream: new Blob([Uint8Array.from(object.bytes)]).stream() } : null;
    }),
    put: vi.fn(async (input: { pathname: string; body: Buffer; contentType: string }) => {
      objects.set(input.pathname, { bytes: input.body, contentType: input.contentType });
      return {};
    }),
  } as unknown as Parameters<typeof prepareWikiReleaseImages>[0]['publicStore'];
  return { document, objects, publicStore, urls };
}

describe('prepareWikiReleaseImages', () => {
  it('completes entity images and prepares each distinct image once', async () => {
    const { document, objects, publicStore, urls } = release(3);

    const first = await prepareWikiReleaseImages({ contentBaseUrl: baseUrl, document, publicStore, derive: frameOnlyJpeg });

    expect(first).toMatchObject({ imageCount: 3, created: 3, reused: 0, pending: 0 });
    expect(first.entries.map(({ entryId, kind, images, externalImageCount }) => (
      { entryId, kind, images: images.length, externalImageCount }
    ))).toEqual([
      { entryId: 'hero', kind: 'character', images: 1, externalImageCount: 1 },
      { entryId: 'atlas', kind: 'worldbook', images: 3, externalImageCount: 0 },
    ]);
    const [hero] = first.entries[0]!.images;
    expect(managedImageSchema.parse(hero)).toMatchObject({
      url: urls[0],
      theme: '战斗',
      width: 800,
      height: 1_200,
      og: { width: 512, height: 768 },
    });
    // Every OG URL the entries name now exists in the public store.
    for (const { images } of first.entries) {
      for (const { og } of images) expect(objects.get(og.url.slice(baseUrl.length))?.contentType).toBe('image/jpeg');
    }

    const second = await prepareWikiReleaseImages({ contentBaseUrl: baseUrl, document, publicStore, derive: frameOnlyJpeg });
    expect(second).toMatchObject({ created: 0, reused: 3, pending: 0 });
    expect(second.entries).toEqual(first.entries);
  });

  it('only reports missing derivatives when it is not applied', async () => {
    const { document, objects, publicStore } = release(3);
    const derive = vi.fn(frameOnlyJpeg);
    const options = { contentBaseUrl: baseUrl, document, publicStore, derive };

    const plan = await prepareWikiReleaseImages({ ...options, apply: false });
    expect(plan).toMatchObject({ imageCount: 3, created: 0, reused: 0, pending: 3 });
    expect(derive).not.toHaveBeenCalled();
    expect(objects.size).toBe(3);

    await prepareWikiReleaseImages(options);
    expect(await prepareWikiReleaseImages({ ...options, apply: false }))
      .toMatchObject({ created: 0, reused: 3, pending: 0 });
  });

  it('reads and prepares only the images of the entries it is given', async () => {
    const { document, objects, publicStore } = release(3);
    const unrelated = [...objects.keys()].filter((pathname) => !pathname.endsWith(
      `${createHash('sha256').update('image 0').digest('hex')}.webp`,
    ));
    // The unrelated images are gone, so preparing them would fail.
    for (const pathname of unrelated) objects.delete(pathname);

    const prepared = await prepareWikiReleaseImages({
      contentBaseUrl: baseUrl, document, publicStore, derive: frameOnlyJpeg, entryIds: new Set(['hero']),
    });
    expect(prepared).toMatchObject({ imageCount: 1, created: 1, pending: 0 });
    expect(prepared.entries.map(({ entryId }) => entryId)).toEqual(['hero']);
  });

  it('resumes the pending suffix without probing completed images again', async () => {
    const { document, objects, publicStore } = release(100);
    const options = { contentBaseUrl: baseUrl, document, publicStore, derive: frameOnlyJpeg };

    const first = await prepareWikiReleaseImages(options);
    expect(first.pending).toBeGreaterThan(0);
    expect(first.pending).toBe(100 - first.created);

    let last = first;
    while (last.pending > 0) {
      const remaining = last.pending;
      last = await prepareWikiReleaseImages({ ...options, remaining });
      expect(last.pending).toBeLessThan(remaining);
    }
    expect(publicStore.head).toHaveBeenCalledTimes(100);
    expect(last.entries[1]!.images.every(({ og }) => objects.has(og.url.slice(baseUrl.length)))).toBe(true);
  });

  it('reuses derivatives from a lost batch without revisiting the checkpointed prefix', async () => {
    const { document, publicStore } = release(6);
    const options = { contentBaseUrl: baseUrl, document, publicStore, derive: frameOnlyJpeg, limit: 2 };
    const first = await prepareWikiReleaseImages(options);
    const resume = { ...options, remaining: first.pending };
    // The second step stored its derivatives, but its response never reached the Workflow.
    const lost = await prepareWikiReleaseImages(resume);
    vi.mocked(publicStore.head).mockClear();
    const retry = await prepareWikiReleaseImages(resume);
    expect(publicStore.head).toHaveBeenCalledTimes(first.pending);
    expect(retry).toMatchObject({ reused: lost.created, created: lost.pending, pending: 0 });
  });
});

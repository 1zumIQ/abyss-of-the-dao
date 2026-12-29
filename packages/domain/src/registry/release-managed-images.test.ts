import { describe, expect, it } from 'vitest';

import { managedImageSchema } from '@daoyuan/content/images';

import {
  createReleaseImageProjector,
  type ReleaseManagedImageAsset,
} from './release-managed-images';

const baseUrl = 'https://objects.example/';
const sha = (digit: string) => digit.repeat(64);
const assetPathname = (digit: string) => (
  `packages/018f0000-0000-7000-8000-000000000002/releases/1.2.0/assets/${sha(digit)}.webp`
);

function asset(digit: string, width: number, height: number): ReleaseManagedImageAsset {
  return {
    label: `image ${digit}`,
    path: `images/${digit}.webp`,
    pathname: assetPathname(digit),
    blobId: `sha256:${sha(digit)}`,
    sha256: sha(digit),
    byteLength: 1_024,
    mediaType: 'image/webp',
    width,
    height,
    normalizerVersion: 'static-lossless-webp-v3',
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  } as ReleaseManagedImageAsset;
}

describe('release image projection', () => {
  const document = { assets: { portrait: asset('a', 1_024, 1_536), map: asset('b', 2_000, 1_000) } };
  const projectImages = createReleaseImageProjector(baseUrl, document);

  it('completes release images from their assets and the shared OG profile', () => {
    const projection = projectImages([
      { url: `${baseUrl}${assetPathname('a')}`, theme: '战斗', tags: ['立绘'], comment: '第二章' },
      { url: `${baseUrl}${assetPathname('b')}`, theme: 'map', tags: [] },
      { url: `${baseUrl}${assetPathname('a')}`, theme: 'female', tags: [] },
    ]);

    expect(projection.images).toEqual([
      {
        url: `${baseUrl}${assetPathname('a')}`,
        theme: '战斗',
        tags: ['立绘'],
        comment: '第二章',
        width: 1_024,
        height: 1_536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
        og: {
          url: `${baseUrl}${assetPathname('a').replace('.webp', '.og-512w-q88.jpg')}`,
          width: 512,
          height: 768,
        },
      },
      expect.objectContaining({ theme: 'map', og: expect.objectContaining({ width: 512, height: 256 }) }),
      expect.objectContaining({ theme: 'female', width: 1_024 }),
    ]);
    for (const image of projection.images) expect(managedImageSchema.safeParse(image).success).toBe(true);
    expect(projection.assets.map(({ pathname }) => pathname)).toEqual([assetPathname('a'), assetPathname('b')]);
    expect(projection.external).toEqual([]);
  });

  it('leaves an image the release does not own out of the managed set', () => {
    const elsewhere = { url: 'https://images.example/portrait.png', theme: 'default', tags: [] };
    const otherRelease = { url: `${baseUrl}${assetPathname('c')}`, theme: 'default', tags: [] };

    const projection = projectImages([elsewhere, otherRelease]);

    expect(projection).toEqual({ images: [], assets: [], external: [elsewhere, otherRelease] });
  });
});

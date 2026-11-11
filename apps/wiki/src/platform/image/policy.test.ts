import { describe, expect, it } from 'vitest';

import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  workshopDymodReleaseAssetOgPathname,
} from '@daoyuan/domain/dymod/release-asset-pathname';

import { buildCloudflareWikiImageUrl, resolveCloudflareWikiImageSource } from './policy';

const workshopOrigin = 'https://workshop-objects.example';
const pathname = buildWorkshopDymodReleaseAssetPathnameV1({
  packageRecordId: '018f0000-0000-7000-8000-000000000002',
  version: '1.12.0',
  sha256: 'ab'.repeat(32),
});

describe('Wiki image delivery policy', () => {
  it('sends a published Workshop image through the image endpoint like a catalog image', () => {
    const source = resolveCloudflareWikiImageSource(`${workshopOrigin}/${pathname}`);
    expect(source).toBe(`/_daoyuan/image/${pathname}`);
    expect(buildCloudflareWikiImageUrl(source!, 300)).toBe(
      `/_next/image?url=${encodeURIComponent(`/_daoyuan/image/${pathname}`)}&w=384&q=75`,
    );

    const catalog = resolveCloudflareWikiImageSource(
      'https://cdn.example/characters/images/v1/%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
    );
    expect(catalog).toBe('/_daoyuan/image/characters/images/v1/%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp');
    expect(buildCloudflareWikiImageUrl(catalog!, 300)).toContain('w=384');
  });

  it('leaves OG derivatives and other Workshop objects to their origin', () => {
    for (const url of [
      `${workshopOrigin}/${workshopDymodReleaseAssetOgPathname(pathname)}`,
      `${workshopOrigin}/${pathname}?download=1`,
      `http://workshop-objects.example/${pathname}`,
      `${workshopOrigin}/packages/018f0000-0000-7000-8000-000000000002/releases/1.12.0/artifact.dymod`,
    ]) {
      expect(resolveCloudflareWikiImageSource(url)).toBeNull();
    }
    expect(buildCloudflareWikiImageUrl('/_daoyuan/image/packages/x/releases/1.0.0/assets/a.webp', 300)).toBeNull();
  });
});

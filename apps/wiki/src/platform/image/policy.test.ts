import { describe, expect, it } from 'vitest';

import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetOgPathname,
} from '@daoyuan/content/workshop-identity/release-object-pathname';

import { buildCloudflareWikiImageUrl, resolveCloudflareWikiImageSource } from './policy';

const workshopOrigin = 'https://workshop-objects.example';
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const sha256 = 'ab'.repeat(32);
/** Release-keyed image of an earlier release. */
const pathname = buildWorkshopDymodReleaseAssetPathnameV1({ packageRecordId, version: '1.12.0', sha256 });
/** Package-shared image of a current release. */
const sharedPathname = buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId, sha256 });

describe('Wiki image delivery policy', () => {
  it.each([
    ['release-keyed', pathname],
    ['package-shared', sharedPathname],
  ])('sends a %s published Workshop image through the image endpoint like a catalog image', (_layout, imagePathname) => {
    const source = resolveCloudflareWikiImageSource(`${workshopOrigin}/${imagePathname}`);
    expect(source).toBe(`/_daoyuan/image/${imagePathname}`);
    expect(buildCloudflareWikiImageUrl(source!, 300)).toBe(
      `/_next/image?url=${encodeURIComponent(`/_daoyuan/image/${imagePathname}`)}&w=384&q=75`,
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
      `${workshopOrigin}/${workshopDymodReleaseAssetOgPathname(sharedPathname)}`,
      `${workshopOrigin}/${pathname}?download=1`,
      `${workshopOrigin}/${sharedPathname}?download=1`,
      `${workshopOrigin}/${sharedPathname.replace('.webp', '.png')}`,
      `${workshopOrigin}/packages/${packageRecordId}/drafts/${sha256}.webp`,
      `${workshopOrigin}/packages/${packageRecordId}/drafts/private/assets/${sha256}.webp`,
      `${workshopOrigin}/packages/${packageRecordId}/extra/assets/${sha256}.webp`,
      `${workshopOrigin}/packages/${packageRecordId}/assets/extra/${sha256}.webp`,
      `${workshopOrigin}/packages/${packageRecordId}/assets/${sha256.toUpperCase()}.webp`,
      `http://workshop-objects.example/${pathname}`,
      `${workshopOrigin}/packages/018f0000-0000-7000-8000-000000000002/releases/1.12.0/artifact.dymod`,
    ]) {
      expect(resolveCloudflareWikiImageSource(url)).toBeNull();
    }
    expect(buildCloudflareWikiImageUrl('/_daoyuan/image/packages/x/releases/1.0.0/assets/a.webp', 300)).toBeNull();
    expect(buildCloudflareWikiImageUrl('/_daoyuan/image/packages/x/assets/a.webp', 300)).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterPortraits } from '@daoyuan/catalog/character/domain';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';
import { getImageRequest } from '@/platform/image/client';
import { prefetchCharacterPortraitThumbnails } from './prefetch-character-portrait-thumbnails';

const portraitUrl = [
  'https://assets.example/characters/images/v1/',
  '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
].join('');

const portraits: CharacterPortraits = {
  default: [{
    url: portraitUrl,
    width: 1_024,
    height: 1_536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: portraitUrl,
      width: 1_024,
      height: 1_536,
    },
  }],
  female: [],
  special: [],
};

const createdImages: FakeImage[] = [];
const prefetchCleanups: Array<() => void> = [];

class FakeImage {
  decoding = '';
  fetchPriority = '';
  src = '';
  currentSrc = '';
  sizes = '';
  srcset = '';
  onload: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor() {
    createdImages.push(this);
  }
}

describe('character portrait thumbnail prefetch', () => {
  afterEach(() => {
    for (const cleanup of prefetchCleanups.splice(0)) cleanup();
    createdImages.length = 0;
    vi.unstubAllGlobals();
  });

  it('requests the same deterministic thumbnail URL as the progressive image and records a handoff on load', async () => {
    vi.stubGlobal('Image', FakeImage);

    prefetchCleanups.push(prefetchCharacterPortraitThumbnails(portraits)!);
    const expectedUrl = getImageRequest({
      src: portraitUrl,
      width: 256,
      height: 384,
    }).src;

    expect(createdImages).toHaveLength(1);
    const image = createdImages[0]!;
    expect(image.src).toBe(expectedUrl);
    expect(image.srcset).toBe('');
    expect(image.sizes).toBe('');
    expect(decodedImageHandoffFor(portraitUrl)).toBeUndefined();

    image.currentSrc = expectedUrl;
    image.onload?.(new Event('load'));
    await Promise.resolve();
    await Promise.resolve();

    expect(decodedImageHandoffFor(portraitUrl)).toBe(expectedUrl);
  });

  it('skips already prefetched and in-flight portraits', () => {
    vi.stubGlobal('Image', FakeImage);
    const secondPortraitUrl = portraitUrl.replace('0123456789', 'fedcba9876');
    const secondPortraits: CharacterPortraits = {
      ...portraits,
      default: [{ ...portraits.default[0]!, url: secondPortraitUrl }],
    };

    prefetchCleanups.push(prefetchCharacterPortraitThumbnails(secondPortraits)!);
    prefetchCleanups.push(prefetchCharacterPortraitThumbnails(secondPortraits)!);
    expect(createdImages).toHaveLength(1);
  });

  it('prefetches every Preview resource when another decoded size exists', async () => {
    vi.stubGlobal('Image', FakeImage);
    const firstPortraitUrl = portraitUrl.replace('0123456789', '0a1b2c3d4e');
    const secondPortraitUrl = portraitUrl.replace('0123456789', 'abcdef0123');
    const thirdPortraitUrl = portraitUrl.replace('0123456789', '123456789a');
    const recordedPortraits: CharacterPortraits = {
      ...portraits,
      default: [
        { ...portraits.default[0]!, url: firstPortraitUrl },
        { ...portraits.default[0]!, url: secondPortraitUrl },
        { ...portraits.default[0]!, url: thirdPortraitUrl },
      ],
    };
    const previewResources = recordedPortraits.default.map((portrait) => getImageRequest({
      src: portrait.url,
      width: 256,
      height: 384,
    }).src);
    const otherDecodedResource = getImageRequest({
      src: firstPortraitUrl,
      width: 384,
      height: 576,
    }).src;
    const absoluteOtherDecodedResource = new URL(
      otherDecodedResource,
      window.location.href,
    ).href;
    expect(absoluteOtherDecodedResource).not.toBe(
      new URL(previewResources[0]!, window.location.href).href,
    );
    recordDecodedImageHandoff(firstPortraitUrl, absoluteOtherDecodedResource);

    prefetchCleanups.push(prefetchCharacterPortraitThumbnails(recordedPortraits)!);

    for (const [index, expectedResource] of previewResources.entries()) {
      const image = createdImages[index];
      expect(image?.src).toBe(expectedResource);
      image!.currentSrc = expectedResource;
      image!.onload?.(new Event('load'));
      await Promise.resolve();
      await Promise.resolve();
    }
  });

  it('skips a portrait only when its exact Preview resource is decoded', () => {
    vi.stubGlobal('Image', FakeImage);
    const recordedPortraitUrl = portraitUrl.replace('0123456789', 'aabbcc1122');
    const recordedPortraits: CharacterPortraits = {
      ...portraits,
      default: [{ ...portraits.default[0]!, url: recordedPortraitUrl }],
    };
    const previewResource = getImageRequest({
      src: recordedPortraitUrl,
      width: 256,
      height: 384,
    }).src;
    recordDecodedImageHandoff(
      recordedPortraitUrl,
      new URL(previewResource, window.location.href).href,
    );

    prefetchCleanups.push(prefetchCharacterPortraitThumbnails(recordedPortraits)!);

    expect(createdImages).toHaveLength(0);
  });
});

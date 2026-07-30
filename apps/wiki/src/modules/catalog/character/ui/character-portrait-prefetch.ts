'use client';

import { getImageProps } from 'next/image';
import type {
  CharacterPortraits,
  PortraitAsset,
} from '@daoyuan/catalog/character/domain';
import {
  isCharacterPortraitThumbnailLoaded,
  isOriginalCharacterPortraitLoaded,
  rememberCharacterPortraitThumbnailFromImage,
} from './character-portrait-load-state';

const PREFETCH_THUMBNAIL_WIDTH = 256;
const pendingThumbnails = new Map<string, HTMLImageElement>();

function uniqueCharacterPortraits(portraits: CharacterPortraits) {
  const uniquePortraits = new Map<string, PortraitAsset>();

  for (const group of [portraits.default, portraits.female, portraits.special]) {
    for (const portrait of group) {
      const url = portrait.url.trim();
      if (url && !uniquePortraits.has(url)) uniquePortraits.set(url, portrait);
    }
  }

  return uniquePortraits.values();
}

function thumbnailRequestProps(portrait: PortraitAsset, url: string) {
  const height = Math.max(
    1,
    Math.round(PREFETCH_THUMBNAIL_WIDTH * portrait.height / portrait.width),
  );

  return getImageProps({
    src: url,
    alt: '',
    width: PREFETCH_THUMBNAIL_WIDTH,
    height,
    quality: 75,
  }).props;
}

function settleThumbnailPrefetch(
  url: string,
  image: HTMLImageElement,
  loaded: boolean,
) {
  if (pendingThumbnails.get(url) !== image) return;

  pendingThumbnails.delete(url);
  if (loaded) rememberCharacterPortraitThumbnailFromImage(url, image);
}

export function prefetchCharacterPortraitThumbnails(
  portraits: CharacterPortraits,
  activeOriginalUrl?: string,
) {
  if (typeof window === 'undefined') return;

  for (const portrait of uniqueCharacterPortraits(portraits)) {
    const url = portrait.url.trim();
    if (
      url === activeOriginalUrl
      || isOriginalCharacterPortraitLoaded(url)
      || isCharacterPortraitThumbnailLoaded(url)
      || pendingThumbnails.has(url)
    ) {
      continue;
    }

    const image = new window.Image();
    const request = thumbnailRequestProps(portrait, url);
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => settleThumbnailPrefetch(url, image, true);
    image.onerror = () => settleThumbnailPrefetch(url, image, false);
    pendingThumbnails.set(url, image);

    if (request.sizes) image.sizes = request.sizes;
    if (request.srcSet) image.srcset = request.srcSet;
    // Assign src last so responsive candidates are available before discovery.
    image.src = request.src;
  }
}

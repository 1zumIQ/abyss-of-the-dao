import 'server-only';

import { findDatasetCharacterByName } from '@/modules/catalog/character/query';
import { WIKI_SITE_NAME } from '@/modules/catalog/publishing/metadata';
import {
  createShareOgHandler,
  OG_FONT_NAME,
  type ImageResponseFont,
  type ShareOgHandlerOptions,
} from '@daoyuan/sharing/og';
import { ogFontUrl, OG_FONT_WEIGHTS } from '@/platform/fonts/config';
import { getRequestOrigin } from '@/platform/http/server';
import { createWikiProviderCacheHeaders } from '#wiki/provider/cache-headers';
import { parseWikiProviderFontOriginConfig } from '#wiki/provider/fonts';
import { defaultShareStore } from './share-store';

const OG_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
const OG_CDN_CACHE_CONTROL = 'public, s-maxage=3600';
const OG_SUCCESS_RESPONSE_HEADERS = Object.freeze({
  'Cache-Control': OG_BROWSER_CACHE_CONTROL,
  ...createWikiProviderCacheHeaders(OG_CDN_CACHE_CONTROL),
});
const OG_ERROR_RESPONSE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});
let ogFontsPromise: Promise<ImageResponseFont[]> | null = null;

async function loadBundledOgFonts(): Promise<ImageResponseFont[]> {
  if (ogFontsPromise) {
    return ogFontsPromise;
  }

  const fontsPromise = (async () => {
    const { origin, invalidVariables } = parseWikiProviderFontOriginConfig(process.env);
    if (!origin) {
      if (invalidVariables.length > 0) {
        throw new Error(`OG font origin is not configured (${invalidVariables.join(', ')})`);
      }
      return [];
    }

    return Promise.all(
      OG_FONT_WEIGHTS.map(async (weight) => {
        const url = ogFontUrl(origin, weight);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Failed to fetch font from ${url}: ${response.statusText}`);
        }
        return {
          name: OG_FONT_NAME,
          data: await response.arrayBuffer(),
          weight,
          style: 'normal' as const,
        };
      })
    );
  })();
  ogFontsPromise = fontsPromise;
  // Concurrent callers share one load; a failed load must not outlive itself, so the next request retries.
  fontsPromise.catch(() => {
    if (ogFontsPromise === fontsPromise) ogFontsPromise = null;
  });

  return fontsPromise;
}

type WikiOgHandlerOptions = Pick<ShareOgHandlerOptions, 'ImageResponse'>
  & Partial<Pick<ShareOgHandlerOptions, 'loadFonts' | 'store'>>
  & { wikiAvatarUrl: string };

/** Binds the share OG renderer to Wiki's catalog, fonts, origin and cache headers. */
export function createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
  loadFonts = loadBundledOgFonts,
  store = defaultShareStore,
}: WikiOgHandlerOptions) {
  return createShareOgHandler({
    ImageResponse,
    loadFonts,
    store,
    findCharacter: findDatasetCharacterByName,
    resolveOrigin: getRequestOrigin,
    siteName: WIKI_SITE_NAME,
    siteAvatarUrl: wikiAvatarUrl,
    responseHeaders: {
      success: OG_SUCCESS_RESPONSE_HEADERS,
      error: OG_ERROR_RESPONSE_HEADERS,
    },
  });
}

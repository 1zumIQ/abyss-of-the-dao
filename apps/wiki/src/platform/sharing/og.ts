import 'server-only';

import { WIKI_SITE_NAME } from '@/platform/publishing/metadata';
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
import { wikiCatalog } from '@/platform/catalog';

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
let ogFonts: ImageResponseFont[] | null = null;

/**
 * The bundled OG fonts. Only loaded fonts are kept for the isolate: a fetch
 * in progress belongs to the request that started it, so a later request
 * fetches its own until one has completed, and a failed load is not kept.
 */
async function loadBundledOgFonts(): Promise<ImageResponseFont[]> {
  if (ogFonts) return ogFonts;

  const { origin, invalidVariables } = parseWikiProviderFontOriginConfig(process.env);
  if (!origin) {
    if (invalidVariables.length > 0) {
      throw new Error(`OG font origin is not configured (${invalidVariables.join(', ')})`);
    }
    return [];
  }

  const fonts = await Promise.all(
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
  ogFonts = fonts;
  return fonts;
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
    findCharacter: wikiCatalog.findDatasetCharacterByName,
    resolveOrigin: getRequestOrigin,
    siteName: WIKI_SITE_NAME,
    siteAvatarUrl: wikiAvatarUrl,
    responseHeaders: {
      success: OG_SUCCESS_RESPONSE_HEADERS,
      error: OG_ERROR_RESPONSE_HEADERS,
    },
  });
}

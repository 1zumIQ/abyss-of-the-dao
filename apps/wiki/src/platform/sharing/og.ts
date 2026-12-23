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
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { parseWikiProviderFontOriginConfig } from '#wiki/provider/fonts';
import { defaultShareStore } from './share-store';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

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
const loadBundledOgFonts = Effect.fn('wiki.og.load-bundled-fonts')(function* (): Effect.fn.Return<ImageResponseFont[], unknown> {
  if (ogFonts) return ogFonts;

  const { origin, invalidVariables } = parseWikiProviderFontOriginConfig(process.env);
  if (!origin) {
    if (invalidVariables.length > 0) {
      return yield* Effect.fail(new Error(`OG font origin is not configured (${invalidVariables.join(', ')})`));
    }
    return [];
  }

  const fonts = yield* Effect.forEach(OG_FONT_WEIGHTS, (weight) => Effect.gen(function* () {
    const url = ogFontUrl(origin, weight);
    const response = yield* portStep(() => fetch(url));
    if (!response.ok) {
      return yield* Effect.fail(new Error(`OG font ${url} answered ${response.status}`));
    }
    return {
      name: OG_FONT_NAME,
      data: yield* portStep(() => response.arrayBuffer()),
      weight,
      style: 'normal' as const,
    };
  }), { concurrency: 'unbounded' });
  ogFonts = fonts;
  return fonts;
});

type WikiOgHandlerOptions = Pick<ShareOgHandlerOptions, 'ImageResponse'>
  & Partial<Pick<ShareOgHandlerOptions, 'loadFonts' | 'store'>>
  & { wikiAvatarUrl: string };

/** Binds the share OG renderer to Wiki's catalog, fonts, origin and cache headers. */
export function createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
  loadFonts = promiseFunction(loadBundledOgFonts),
  store = defaultShareStore,
}: WikiOgHandlerOptions) {
  return createShareOgHandler({
    ImageResponse,
    loadFonts,
    store,
    findCharacter: wikiCatalog.findDatasetCharacterByName,
    resolveOrigin: getRequestOrigin,
    reportRejection: (reason) => logWikiServerFailure({
      event: 'share_og_rejected',
      operation: 'render_share_og',
      reason,
    }, undefined, 'warning'),
    reportFailure: (error) => logWikiServerFailure({
      event: 'wiki_share_og_failure',
      operation: 'render_share_og',
    }, error),
    siteName: WIKI_SITE_NAME,
    siteAvatarUrl: wikiAvatarUrl,
    responseHeaders: {
      success: OG_SUCCESS_RESPONSE_HEADERS,
      error: OG_ERROR_RESPONSE_HEADERS,
    },
  });
}

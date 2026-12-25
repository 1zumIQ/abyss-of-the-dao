import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import {
  createOgRenderer,
  createOgResolver,
  createOgSansFonts,
  loadOgPicture,
  OG_REJECTIONS,
  type OgImageResponse,
} from '@daoyuan/sharing/og';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

import { wikiCatalog } from '@/platform/catalog';
import { createWikiProviderCacheHeaders } from '#wiki/provider/cache-headers';
import { parseWikiProviderFontOriginConfig } from '#wiki/provider/fonts';
import { defaultShareStore } from './share-store';

const SUCCESS_HEADERS = Object.freeze({
  'Content-Type': 'image/png',
  'Cache-Control': 'public, max-age=0, must-revalidate',
  ...createWikiProviderCacheHeaders('public, s-maxage=3600'),
});
const ERROR_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});

function fontOrigin(): string {
  const { origin, invalidVariables } = parseWikiProviderFontOriginConfig(process.env);
  if (!origin) throw new Error(`OG font origin is not configured (${invalidVariables.join(', ')})`);
  return origin;
}

/**
 * The image route the OG Worker's own route replaces. It draws the same cards
 * of builtin characters and their shares, so removing that Worker's route
 * brings those images back here; titles set in the body face, which is the
 * only one this deployment loads.
 */
export function createOgHandler({ ImageResponse, logo, readShare = defaultShareStore.get }: Readonly<{
  ImageResponse: OgImageResponse;
  logo: string;
  readShare?: typeof defaultShareStore.get;
}>) {
  const resolve = createOgResolver({ readShare, findCharacter: wikiCatalog.findDatasetCharacterByName });
  const render = createOgRenderer({ ImageResponse, logo, loadFonts: createOgSansFonts(fontOrigin), loadPicture: loadOgPicture });

  const respond = Effect.fn('wiki.og.respond')(function* (request: Request) {
    const resolution = yield* resolve(new URL(request.url));
    if (resolution.kind === 'missing') return new Response('Not found', { status: 404, headers: ERROR_HEADERS });
    if (resolution.kind === 'rejected') {
      logWikiServerFailure({ event: 'share_og_rejected', operation: 'render_share_og', reason: resolution.reason }, undefined, 'warning');
      return new Response(OG_REJECTIONS[resolution.reason], { status: 400, headers: ERROR_HEADERS });
    }
    return new Response(yield* render(resolution.card, resolution.locale), { headers: SUCCESS_HEADERS });
  });

  return (request: Request): Promise<Response> => runPromise(respond(request).pipe(
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => {
      const failureId = logWikiServerFailure({ event: 'wiki_share_og_failure', operation: 'render_share_og' }, error);
      return new Response('Failed to generate image', { status: 500, headers: { ...ERROR_HEADERS, [FAILURE_ID_HEADER]: failureId } });
    })),
  ));
}

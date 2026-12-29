import * as Effect from 'effect/Effect';

import { matchesIfMatch, matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createIngressAdmission, refusedIngressResponse, type IngressRateLimiter } from '@daoyuan/http/ingress-rate-limit';
import type { Locale } from '@daoyuan/i18n/core';
import { logServerFailure } from '@daoyuan/monitoring/failure-record';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { parseOgImagePath, SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';
import { OG_REJECTIONS, type createOgRenderer, type OgCard, type OgResolution } from '@daoyuan/sharing/og';

export type OgServer = Readonly<{
  limiter: IngressRateLimiter | undefined;
  resolve(url: URL): Effect.Effect<OgResolution, unknown>;
  render: ReturnType<typeof createOgRenderer>;
  cache: Pick<Cache, 'match' | 'put'>;
  /** Names the deployed renderer: another build draws, and so keeps, its own images. */
  revision: string;
  waitUntil(work: Promise<unknown>): void;
}>;

const OPERATION = 'render_og';

const admitImage = createIngressAdmission<'share_image'>((facts, error) => (
  logServerFailure('og', { event: 'og_ingress_unavailable', ...facts }, error)
));

function answer(request: Request, status: number, body: BodyInit | null, headers: Readonly<Record<string, string>>): Response {
  return new Response(request.method === 'HEAD' || status === 304 ? null : body, {
    status,
    headers: { ...headers, 'X-Daoyuan-Zone': 'og' },
  });
}

const refuse = (request: Request, status: number, text: string, headers: Readonly<Record<string, string>> = {}) => (
  answer(request, status, text, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
);

/** Everything an image is drawn from, as one opaque name that a cache key and a validator can carry. */
const imageDigest = Effect.fn('og.image.digest')(function* (card: OgCard, locale: Locale, revision: string) {
  return yield* portStep(() => digestSha256Hex(new TextEncoder().encode(JSON.stringify([revision, locale, card]))));
});

/** An image the cache cannot answer or keep is drawn again; its record says so. */
const cacheFailed = (stage: 'cache_match' | 'cache_put') => (error: unknown) => Effect.sync(() => {
  logServerFailure('og', { event: 'og_image_cache_failure', operation: OPERATION, stage }, error, 'warning');
  return undefined;
});

/** Counts what drawing costs: which images were kept, drawn or unchanged. It names no subject. */
function logImage(outcome: 'unchanged' | 'stored' | 'rendered', card: OgCard): void {
  console.info(JSON.stringify({ app: 'og', event: 'og_image', operation: OPERATION, outcome, card: card.kind }));
}

/**
 * Answers one social image. Its subject is read from the owner on every
 * request, so a hidden, withdrawn or expired one is gone at once; only a
 * finished PNG is kept, under the digest of what it shows.
 */
export const serveOgImage = Effect.fn('og.serve')(function* (request: Request, server: OgServer) {
  const url = new URL(request.url);
  if (parseOgImagePath(url.pathname) === null) return refuse(request, 404, 'Not found');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return refuse(request, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  }
  const admission = yield* admitImage(request, 'share_image', server.limiter);
  if (admission.kind !== 'admitted') return refusedIngressResponse(request, admission, 10);

  return yield* Effect.gen(function* () {
    const resolution = yield* server.resolve(url);
    if (resolution.kind === 'missing') return refuse(request, 404, 'Not found');
    if (resolution.kind === 'rejected') {
      const failureId = logServerFailure('og', { event: 'og_rejected', operation: OPERATION, reason: resolution.reason }, undefined, 'warning');
      return refuse(request, 400, OG_REJECTIONS[resolution.reason], { [FAILURE_ID_HEADER]: failureId });
    }

    const { card, locale } = resolution;
    const digest = yield* imageDigest(card, locale, server.revision);
    const etag = `"${digest}"`;
    const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: etag };
    const ifMatch = request.headers.get('If-Match');
    if (ifMatch !== null && !matchesIfMatch(ifMatch, etag)) return refuse(request, 412, 'Precondition failed');
    if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
      logImage('unchanged', card);
      return answer(request, 304, null, headers);
    }
    if (request.method === 'HEAD') return answer(request, 200, null, headers);

    const key = new URL(`${SHARE_OG_IMAGE_PATH}/images/${digest}`, url).toString();
    const stored = yield* portStep(() => server.cache.match(key)).pipe(Effect.catch(cacheFailed('cache_match')));
    if (stored) {
      logImage('stored', card);
      return answer(request, 200, stored.body, headers);
    }
    let complete = true;
    const png = yield* server.render(card, locale, () => { complete = false; });
    logImage('rendered', card);
    // The validator names the complete image. A later request must retry the missing emoji.
    if (!complete) return answer(request, 200, png, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    server.waitUntil(runPromise(portStep(() => server.cache.put(key, new Response(png, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800, immutable' },
    }))).pipe(Effect.catch(cacheFailed('cache_put')))));
    return answer(request, 200, png, headers);
  }).pipe(failWithRecordedDefects, Effect.catch((error) => Effect.sync(() => {
    const failureId = logServerFailure('og', { event: 'og_failure', operation: OPERATION }, error);
    return refuse(request, 500, 'Failed to generate image', { [FAILURE_ID_HEADER]: failureId });
  })));
});

import 'server-only';

import { workshopDymodReleaseAssetPathnameSchema } from '@daoyuan/content/workshop-identity/release-object-pathname';
import {
  buildCloudflareImageUrl,
  CLOUDFLARE_IMAGE_QUALITY,
  CLOUDFLARE_IMAGE_ROUTE,
  CLOUDFLARE_IMAGE_SOURCE_PREFIX,
  normalizeCloudflareImageWidth,
} from '@daoyuan/ui/image/cloudflare';

import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { ownValue } from '@daoyuan/monitoring/failure-facts';
import { readFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';

import { parseBareHttpOriginConfig } from '@/platform/assets/config';
import { contentLengthExceedsLimit, readBoundedRequestBody } from '@daoyuan/http/request-body';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { catalogImagePathFromCloudflareSource } from '@/platform/image';
import { portStep, withDeadlineSignal } from '@daoyuan/effect-kit/ports';

import { wikiResponseHeaders } from '../response-headers';

/**
 * What IMAGES produces for a canonical URL beyond the width and quality the
 * URL names. The transform reads these options, and the image cache identity
 * names them.
 */
const IMAGE_OUTPUT = { fit: 'scale-down', format: 'image/webp', anim: false } as const;
/**
 * Raise to move every optimized image to new edge cache entries when output
 * bytes change for a reason `IMAGE_OUTPUT` does not name, such as the source
 * read, the Images service, or fills a bad release left behind. The next
 * request for each image refills it once, as every deployment did before
 * the cache was shared across versions.
 */
const IMAGE_CACHE_REVISION = 1;

/**
 * Props of the cached `WikiImageBinding` invocation. Workers Cache keys an
 * entry by the URL and these props, not by the Worker version
 * (`cache.cross_version_cache`), so a deployment keeps warm images until the
 * output or revision changes.
 */
export const WIKI_IMAGE_CACHE_PROPS: Readonly<{ output: string }> = Object.freeze({
  output: [
    IMAGE_CACHE_REVISION,
    IMAGE_OUTPUT.fit,
    IMAGE_OUTPUT.format,
    IMAGE_OUTPUT.anim ? 'animated' : 'static',
  ].join(':'),
});

const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const IMAGE_CDN_CACHE_CONTROL = 'public, s-maxage=31536000, immutable';
const IMAGE_CONTENT_SECURITY_POLICY = "script-src 'none'; frame-src 'none'; sandbox;";
// Bound buffered public sources before sending them to Images.
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
// Healthy source reads finish in about a second; a stalled body fails fast instead of holding the request.
const SOURCE_DEADLINE_MS = 10_000;

type ImageTransformation = Readonly<{
  response(): Response;
}>;

type ImageTransformer = Readonly<{
  transform(options: Readonly<{
    width: number;
    fit: 'scale-down';
  }>): Readonly<{
    output(options: Readonly<{
      format: 'image/webp';
      quality: typeof CLOUDFLARE_IMAGE_QUALITY;
      anim: false;
    }>): Promise<ImageTransformation>;
  }>;
}>;

type SourceFailureTelemetry = {
  sourceFetchDurationMs?: number;
  sourceFirstByteDurationMs?: number;
  sourceBodyBytes?: number;
  sourceContentLength?: number | null;
  sourceContentEncoding?: string | null;
  sourceContentType?: string | null;
  sourceCacheStatus?: string | null;
  sourceAge?: number | null;
  sourceColo?: string | null;
};

export type WikiImageOptimizationEnvironment = Readonly<{
  DAOYUAN_ASSET_ORIGIN?: string;
  DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN?: string;
  IMAGES: Readonly<{
    input(stream: ReadableStream<Uint8Array>): ImageTransformer;
  }>;
}>;

function errorResponse(status: number, message: string, allow?: string, failureId?: string): Response {
  return new Response(message, {
    status,
    headers: wikiResponseHeaders({
      ...(allow ? { Allow: allow } : {}),
      ...(failureId === undefined ? {} : { [FAILURE_ID_HEADER]: failureId }),
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    }),
  });
}

function isPrivateImageRequest(url: URL): boolean {
  return url.pathname === CLOUDFLARE_IMAGE_ROUTE
    && url.searchParams.getAll('url').some(
      (source) => source.startsWith(CLOUDFLARE_IMAGE_SOURCE_PREFIX),
    );
}

function parseRequestedWidth(value: string): number {
  if (!/^[1-9]\d*$/u.test(value)) return Number.NaN;
  return Number(value);
}

function workshopImagePathFromCloudflareSource(source: string): string | null {
  if (!source.startsWith(CLOUDFLARE_IMAGE_SOURCE_PREFIX)) return null;
  const pathname = source.slice(CLOUDFLARE_IMAGE_SOURCE_PREFIX.length);
  return workshopDymodReleaseAssetPathnameSchema.safeParse(pathname).success ? `/${pathname}` : null;
}

/**
 * Why an image URL is not one the Wiki publishes: which part differs, never its
 * value. `encoding` is a published image spelled differently, such as with a
 * decoded source, which would fill a second cache entry for the same bytes.
 */
type ImageRequestRejection = 'parameters' | 'quality' | 'source' | 'width' | 'encoding';

function parseImageRequest(url: URL): Readonly<{ assetPath: string; width: number }> | ImageRequestRejection {
  const { url: source, w, q, ...others } = Object.fromEntries(url.searchParams);
  if (
    source === undefined || w === undefined || q === undefined
    || Object.keys(others).length > 0 || url.searchParams.size !== 3
  ) {
    return 'parameters';
  }
  if (q !== String(CLOUDFLARE_IMAGE_QUALITY)) return 'quality';
  const assetPath = catalogImagePathFromCloudflareSource(source)
    ?? workshopImagePathFromCloudflareSource(source);
  if (!assetPath) return 'source';
  const width = parseRequestedWidth(w);
  if (normalizeCloudflareImageWidth(width) !== width) return 'width';
  if (buildCloudflareImageUrl(source, width) !== `${url.pathname}${url.search}`) return 'encoding';
  return { assetPath, width };
}

export function resolveWikiImageOptimizationRequest(
  request: Request,
): Readonly<{ assetPath: string; width: number }> | Response | undefined {
  const url = new URL(request.url);
  if (!isPrivateImageRequest(url)) return undefined;
  if (request.method !== 'GET') return errorResponse(405, 'Method Not Allowed', 'GET');
  const image = parseImageRequest(url);
  if (typeof image !== 'string') return image;
  logWikiServerFailure({ event: 'wiki_image_rejected', operation: 'optimize_image', reason: image }, undefined, 'warning');
  return errorResponse(400, 'Invalid image request');
}

function upstreamImageRequest(assetOrigin: string, assetPath: string, signal: AbortSignal): Request {
  return new Request(new URL(assetPath, assetOrigin), {
    method: 'GET',
    headers: {
      Accept: 'image/avif,image/webp,image/*',
    },
    redirect: 'manual',
    signal,
  });
}

/** Elapsed milliseconds on the clock's monotonic time, as `runFailurePhase` measures them. */
function elapsedDuration(clock: Clock.Clock, startedAt: bigint): number {
  return Math.max(0, Math.round(Number(clock.monotonicTimeNanosUnsafe() - startedAt) / 1_000_000));
}

function boundedHeaderValue(value: string | null, maxLength: number): string | null {
  const normalized = value?.trim();
  return normalized && normalized.length <= maxLength ? normalized : null;
}

function headerInteger(value: string | null): number | null {
  const normalized = value?.trim();
  if (!normalized || !/^\d+$/u.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function sourceResponseTelemetry(
  source: Response,
  sourceType: string | undefined,
): SourceFailureTelemetry {
  return {
    sourceContentLength: headerInteger(source.headers.get('Content-Length')),
    sourceContentEncoding: boundedHeaderValue(source.headers.get('Content-Encoding'), 64)?.toLowerCase() ?? null,
    sourceContentType: sourceType || null,
    sourceCacheStatus: boundedHeaderValue(source.headers.get('CF-Cache-Status'), 32)?.toUpperCase() ?? null,
    sourceAge: headerInteger(source.headers.get('Age')),
    sourceColo: source.headers.get('CF-Ray')?.match(/-([A-Z]{3})$/u)?.[1] ?? null,
  };
}

/**
 * Reads the complete source before it reaches Images. The binding otherwise pipes the live
 * source stream into its upload, so a stalled or dropped source connection surfaces only as a
 * late transform failure (9504 download timeout or a lost connection).
 */
const readImageSource = Effect.fn('wiki.image.read-source')(function* (
  source: Response,
  body: ReadableStream<Uint8Array>,
  telemetry: SourceFailureTelemetry,
  clock: Clock.Clock,
): Effect.fn.Return<Uint8Array<ArrayBuffer>, unknown> {
  if (contentLengthExceedsLimit(source.headers.get('Content-Length'), MAX_SOURCE_BYTES)) {
    yield* portStep(() => body.cancel());
    return yield* Effect.fail(new Error(`Image source exceeds ${MAX_SOURCE_BYTES} bytes`));
  }
  const bodyStartedAt = clock.monotonicTimeNanosUnsafe();
  telemetry.sourceBodyBytes = 0;
  const observedBody = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      telemetry.sourceFirstByteDurationMs ??= elapsedDuration(clock, bodyStartedAt);
      telemetry.sourceBodyBytes = (telemetry.sourceBodyBytes ?? 0) + chunk.byteLength;
      controller.enqueue(chunk);
    },
  }));
  const bytes = yield* portStep(() => readBoundedRequestBody({ body: observedBody }, MAX_SOURCE_BYTES));
  if (bytes === 'too-large') return yield* Effect.fail(new Error(`Image source exceeds ${MAX_SOURCE_BYTES} bytes`));
  if (bytes === null) return yield* Effect.fail(new Error('Image source is empty'));
  return bytes;
});

function optimizedImageResponse(response: Response): Response {
  const headers = wikiResponseHeaders(response.headers);
  headers.delete('Set-Cookie');
  headers.set('Cache-Control', IMAGE_CACHE_CONTROL);
  headers.set('Cloudflare-CDN-Cache-Control', IMAGE_CDN_CACHE_CONTROL);
  headers.set('Content-Disposition', 'inline');
  headers.set('Content-Security-Policy', IMAGE_CONTENT_SECURITY_POLICY);
  headers.set('Content-Type', IMAGE_OUTPUT.format);
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, {
    status: 200,
    headers,
  });
}

type ImageFailureStage = 'config' | 'source' | 'source_response' | 'transform' | 'transform_response';

/** Why a received provider response was rejected. */
type ImageResponseRejection = 'status' | 'content_type' | 'missing_body';

/**
 * A missing origin or a provider that refuses its answers fails image after
 * image the same way, so an isolate records each such cause once per window.
 */
const recordRefusal = createRepeatedFailures<string>();

/**
 * Image pipeline failure with its source asset, provider status and original
 * exception. Returns the failure ID for the 5xx response; a repeated refusal
 * returns the ID of the record that stands for it.
 */
function logImageFailure(
  stage: ImageFailureStage,
  image: Readonly<{ assetPath: string; width: number }>,
  facts: Readonly<{
    providerStatus?: number;
    rejection?: ImageResponseRejection;
    contentType?: string | null;
    invalidVariables?: readonly string[];
    source?: Readonly<SourceFailureTelemetry>;
    error?: unknown;
  }>,
): string | undefined {
  try {
    const code: unknown = facts.error !== null && typeof facts.error === 'object'
      ? ownValue(facts.error, 'code')
      : undefined;
    const record = (suppressedRecords?: number) => logWikiServerFailure({
      event: 'wiki_image_failure',
      operation: 'optimize_image',
      // `source` covers both the headers and the body; the recorded phase tells them apart.
      stage: readFailurePhase(facts.error)?.phase ?? stage,
      assetPath: image.assetPath,
      width: image.width,
      ...(facts.providerStatus === undefined ? {} : { providerStatus: facts.providerStatus }),
      ...(facts.rejection === undefined ? {} : { rejection: facts.rejection }),
      ...(facts.contentType === undefined ? {} : { contentType: facts.contentType }),
      ...(Number.isSafeInteger(code) ? { providerCode: code } : {}),
      ...(facts.invalidVariables === undefined ? {} : { invalidVariables: facts.invalidVariables }),
      ...(facts.source ?? {}),
      ...(suppressedRecords === undefined ? {} : { suppressedRecords }),
    }, facts.error);
    if (facts.error !== undefined) return record();
    const cause = [stage, facts.providerStatus, facts.rejection, ...facts.invalidVariables ?? []];
    return recordRefusal(cause.join(':'), record);
  } catch {
    // Diagnostics never replace the image response.
    return undefined;
  }
}

function responseRejection(response: Response, status: number): ImageResponseRejection {
  if (response.status !== status) return 'status';
  return response.body ? 'content_type' : 'missing_body';
}

type ImageRequest = Readonly<{ assetPath: string; width: number }>;

/**
 * Fetches and buffers the source under one deadline: a stalled header or body
 * aborts the source request with a `TimeoutError`. The deadline and the phase
 * durations run on the Effect clock, so a test moves them. Answers the bytes,
 * or the response for a source the pipeline rejects.
 */
function readSource(
  assetOrigin: string,
  imageRequest: ImageRequest,
  telemetry: SourceFailureTelemetry,
): Effect.Effect<Uint8Array<ArrayBuffer> | Response, unknown> {
  const sourceTimedOut = () => new DOMException(`Image source exceeded ${SOURCE_DEADLINE_MS} ms`, 'TimeoutError');
  return withDeadlineSignal(SOURCE_DEADLINE_MS, sourceTimedOut, Effect.fnUntraced(function* (signal) {
    const clock = yield* Clock.Clock;
    // The platform traces the source subrequest; its rejection is the source stage.
    const sourceFetchStartedAt = clock.monotonicTimeNanosUnsafe();
    const source = yield* Effect.tryPromise({
      try: () => fetch(upstreamImageRequest(assetOrigin, imageRequest.assetPath, signal)),
      // The platform's rejection stays as raised.
      catch: (cause) => cause,
    }).pipe(withFailurePhase('wiki.image.source_fetch'));
    const sourceFetchDurationMs = elapsedDuration(clock, sourceFetchStartedAt);
    const sourceType = source.headers.get('Content-Type')?.split(';', 1)[0]?.trim();
    const sourceBody = source.body;
    if (source.status !== 200 || !sourceBody || !sourceType?.startsWith('image/')) {
      // Discarding the rejected source body is cleanup; the source rejection
      // logged below is the failure, and a cancel error cannot replace it.
      yield* portStep(() => sourceBody?.cancel()).pipe(Effect.ignore);
      // A missing source is an expected 404, not an image pipeline failure.
      if (source.status === 404) return errorResponse(404, 'Image source unavailable');
      const failureId = logImageFailure('source_response', imageRequest, {
        providerStatus: source.status,
        rejection: responseRejection(source, 200),
        contentType: sourceType ?? null,
      });
      return errorResponse(502, 'Image source unavailable', undefined, failureId);
    }
    Object.assign(telemetry, sourceResponseTelemetry(source, sourceType), { sourceFetchDurationMs });
    return yield* readImageSource(source, sourceBody, telemetry, clock).pipe(
      withFailurePhase('wiki.image.source_body'),
    );
  }));
}

export function handleWikiImageOptimization(
  request: Request,
  environment: WikiImageOptimizationEnvironment,
  { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {},
): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    const imageRequest = resolveWikiImageOptimizationRequest(request);
    if (!imageRequest || imageRequest instanceof Response) return imageRequest;

    const originVariable = imageRequest.assetPath.startsWith('/packages/')
      ? 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN' : 'DAOYUAN_ASSET_ORIGIN';
    const { origin: assetOrigin } = parseBareHttpOriginConfig(
      { [originVariable]: environment[originVariable] }, originVariable,
    );
    if (!assetOrigin) {
      // A deployment without its asset origin cannot serve any image.
      const failureId = logImageFailure('config', imageRequest, { invalidVariables: [originVariable] });
      return errorResponse(503, 'Image origin unavailable', undefined, failureId);
    }

    let stage: ImageFailureStage = 'source';
    const sourceTelemetry: SourceFailureTelemetry = {};
    return yield* Effect.gen(function* () {
      const sourced = yield* readSource(assetOrigin, imageRequest, sourceTelemetry);
      if (sourced instanceof Response) return sourced;
      stage = 'transform';
      const transformed = yield* portStep(() => environment.IMAGES
        .input(new Blob([sourced]).stream())
        .transform({
          width: imageRequest.width,
          fit: IMAGE_OUTPUT.fit,
        })
        .output({
          format: IMAGE_OUTPUT.format,
          quality: CLOUDFLARE_IMAGE_QUALITY,
          anim: IMAGE_OUTPUT.anim,
        })).pipe(withFailurePhase('wiki.image.transform'));
      const response = transformed.response();
      if (!response.ok || !response.body) {
        // Discarding the rejected transform body is cleanup; the transform
        // rejection logged next is the failure, and a cancel error cannot replace it.
        yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
        const failureId = logImageFailure('transform_response', imageRequest, {
          providerStatus: response.status,
          rejection: response.ok ? 'missing_body' : 'status',
        });
        return errorResponse(502, 'Image transformation failed', undefined, failureId);
      }
      return optimizedImageResponse(response);
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        const failureId = logImageFailure(stage, imageRequest, {
          ...(stage === 'source' ? { source: sourceTelemetry } : {}),
          error,
        });
        return errorResponse(
          502,
          stage === 'source' ? 'Image source unavailable' : 'Image transformation failed',
          undefined,
          failureId,
        );
      })),
    );
  }), { runner });
}

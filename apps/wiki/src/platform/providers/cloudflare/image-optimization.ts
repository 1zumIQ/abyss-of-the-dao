import 'server-only';

import {
  readFailurePhase,
  readRuntimeFailureFacts,
  runFailurePhase,
} from '@daoyuan/monitoring/failure-phase';

import { parseAssetOriginConfig } from '@/platform/assets/config';
import { logWikiServerFailure } from '@/platform/observability/server-failure';
import {
  buildCloudflareWikiImageUrl,
  catalogImagePathFromCloudflareSource,
  normalizeWikiImageWidth,
  WIKI_CLOUDFLARE_IMAGE_ROUTE,
  WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX,
  WIKI_IMAGE_QUALITY,
} from '@/platform/image';

import { wikiResponseHeaders } from '../response-headers';

const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const IMAGE_CDN_CACHE_CONTROL = 'public, s-maxage=31536000, immutable';
const IMAGE_CONTENT_SECURITY_POLICY = "script-src 'none'; frame-src 'none'; sandbox;";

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
      quality: typeof WIKI_IMAGE_QUALITY;
      anim: false;
    }>): Promise<ImageTransformation>;
  }>;
}>;

export type WikiImageOptimizationEnvironment = Readonly<{
  DAOYUAN_ASSET_ORIGIN?: string;
  IMAGES: Readonly<{
    input(stream: ReadableStream<Uint8Array>): ImageTransformer;
  }>;
}>;

function errorResponse(status: number, message: string, allow?: string): Response {
  return new Response(message, {
    status,
    headers: wikiResponseHeaders({
      ...(allow ? { Allow: allow } : {}),
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    }),
  });
}

function isPrivateImageRequest(url: URL): boolean {
  return url.pathname === WIKI_CLOUDFLARE_IMAGE_ROUTE
    && url.searchParams.getAll('url').some(
      (source) => source.startsWith(WIKI_CLOUDFLARE_IMAGE_SOURCE_PREFIX),
    );
}

function parseRequestedWidth(value: string): number {
  if (!/^[1-9]\d*$/u.test(value)) return Number.NaN;
  return Number(value);
}

function parseImageRequest(url: URL): Readonly<{
  assetPath: string;
  width: number;
}> | null {
  const keys = [...url.searchParams.keys()];
  if (keys.some((key) => key !== 'url' && key !== 'w' && key !== 'q')) return null;

  const sources = url.searchParams.getAll('url');
  const widths = url.searchParams.getAll('w');
  const qualities = url.searchParams.getAll('q');
  if (
    sources.length !== 1
    || widths.length !== 1
    || qualities.length !== 1
    || qualities[0] !== String(WIKI_IMAGE_QUALITY)
  ) {
    return null;
  }

  const source = sources[0]!;
  const assetPath = catalogImagePathFromCloudflareSource(source);
  const requestedWidth = parseRequestedWidth(widths[0]!);
  const width = normalizeWikiImageWidth(requestedWidth);
  const canonicalUrl = buildCloudflareWikiImageUrl(source, requestedWidth);
  if (
    !assetPath
    || width === null
    || width !== requestedWidth
    || canonicalUrl !== `${url.pathname}${url.search}`
  ) {
    return null;
  }

  return { assetPath, width };
}

export function resolveWikiImageOptimizationRequest(
  request: Request,
): Readonly<{ assetPath: string; width: number }> | Response | undefined {
  const url = new URL(request.url);
  if (!isPrivateImageRequest(url)) return undefined;
  if (request.method !== 'GET') return errorResponse(405, 'Method Not Allowed', 'GET');
  return parseImageRequest(url) ?? errorResponse(400, 'Invalid image request');
}

function upstreamImageRequest(assetOrigin: string, assetPath: string): Request {
  return new Request(new URL(assetPath, assetOrigin), {
    method: 'GET',
    headers: {
      Accept: 'image/avif,image/webp,image/*',
    },
    redirect: 'manual',
  });
}

function optimizedImageResponse(response: Response): Response {
  const headers = wikiResponseHeaders(response.headers);
  headers.delete('Set-Cookie');
  headers.set('Cache-Control', IMAGE_CACHE_CONTROL);
  headers.set('Cloudflare-CDN-Cache-Control', IMAGE_CDN_CACHE_CONTROL);
  headers.set('Content-Disposition', 'inline');
  headers.set('Content-Security-Policy', IMAGE_CONTENT_SECURITY_POLICY);
  headers.set('Content-Type', 'image/webp');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, {
    status: 200,
    headers,
  });
}

type ImageFailureStage = 'source_response' | 'transform' | 'transform_response';

/** Image pipeline failure with its source asset, provider status and original exception. */
function logImageFailure(
  stage: ImageFailureStage,
  image: Readonly<{ assetPath: string; width: number }>,
  facts: Readonly<{ providerStatus?: number; error?: unknown }>,
): void {
  try {
    const code: unknown = facts.error !== null && typeof facts.error === 'object'
      ? Object.getOwnPropertyDescriptor(facts.error, 'code')?.value
      : undefined;
    logWikiServerFailure({
      event: 'wiki_image_failure',
      stage,
      assetPath: image.assetPath,
      width: image.width,
      ...(facts.providerStatus === undefined ? {} : { providerStatus: facts.providerStatus }),
      ...(Number.isSafeInteger(code) ? { providerCode: code } : {}),
      ...(facts.error === undefined ? {} : {
        ...readRuntimeFailureFacts(facts.error),
        ...readFailurePhase(facts.error),
      }),
    }, facts.error);
  } catch {
    // Diagnostics never replace the image response.
  }
}

export async function handleWikiImageOptimization(
  request: Request,
  environment: WikiImageOptimizationEnvironment,
): Promise<Response | undefined> {
  const imageRequest = resolveWikiImageOptimizationRequest(request);
  if (!imageRequest || imageRequest instanceof Response) return imageRequest;

  const { origin: assetOrigin } = parseAssetOriginConfig(
    { DAOYUAN_ASSET_ORIGIN: environment.DAOYUAN_ASSET_ORIGIN },
    'DAOYUAN_ASSET_ORIGIN',
  );
  if (!assetOrigin) return errorResponse(503, 'Image origin unavailable');

  try {
    // The platform traces the source subrequest; its rejection is the source stage.
    const source = await runFailurePhase('wiki.image.source_fetch', () => (
      fetch(upstreamImageRequest(assetOrigin, imageRequest.assetPath))
    ));
    const sourceType = source.headers.get('Content-Type')?.split(';', 1)[0]?.trim();
    if (source.status !== 200 || !source.body || !sourceType?.startsWith('image/')) {
      await source.body?.cancel();
      // A missing source is an expected 404, not an image pipeline failure.
      if (source.status !== 404) logImageFailure('source_response', imageRequest, { providerStatus: source.status });
      return errorResponse(source.status === 404 ? 404 : 502, 'Image source unavailable');
    }

    const body = source.body;
    const transformed = await runFailurePhase('wiki.image.transform', () => environment.IMAGES
      .input(body)
      .transform({
        width: imageRequest.width,
        fit: 'scale-down',
      })
      .output({
        format: 'image/webp',
        quality: WIKI_IMAGE_QUALITY,
        anim: false,
      }));
    const response = transformed.response();
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      logImageFailure('transform_response', imageRequest, { providerStatus: response.status });
      return errorResponse(502, 'Image transformation failed');
    }
    return optimizedImageResponse(response);
  } catch (error) {
    logImageFailure('transform', imageRequest, { error });
    return errorResponse(502, 'Image transformation failed');
  }
}

import { createHash } from 'node:crypto';

import { decodeAuthSessionResponse } from '@daoyuan/auth/contracts';

import { buildCloudflareWikiImageUrl } from '@/platform/image';

const INVALID_CREDENTIALS = {
  Cookie: '__Host-daoyuan-session=cache-verification-invalid; __Host-daoyuan-embed-session=cache-verification-invalid',
  Authorization: 'Bearer cache-verification-invalid',
};

type ImageCacheOptions = Readonly<{ origin: string; imageUrl: string; warmSha256?: string }>;
type Observation = Readonly<{
  name: string;
  status: number;
  imageCacheStatus: string | null;
  cacheStatus: string | null;
  age: string | null;
  colo: string | null;
  bytes?: number;
  sha256?: string;
}>;
type Receipt = {
  verified: boolean;
  origin: string;
  imageUrl: string;
  warmSha256?: string;
  observations: Observation[];
  error?: string;
};
type Fetch = (request: Request) => Promise<Response>;

/**
 * Validates an HTTPS origin and an existing canonical public image URL on it,
 * and the optional SHA-256 of the bytes another deployment cached for it.
 */
export function imageCacheOptions(options: ImageCacheOptions): ImageCacheOptions {
  const origin = new URL(options.origin);
  const image = new URL(options.imageUrl);
  const source = image.searchParams.get('url') ?? '';
  const canonical = buildCloudflareWikiImageUrl(source, Number(image.searchParams.get('w')));
  if (
    origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash
    || image.origin !== origin.origin || image.username || image.password || image.hash
    || canonical !== `${image.pathname}${image.search}`
  ) {
    throw new Error('Provide an HTTPS origin and an existing canonical public image URL on that origin');
  }
  if (options.warmSha256 !== undefined && !/^[a-f0-9]{64}$/u.test(options.warmSha256)) {
    throw new Error('Provide the warm image digest as 64 lowercase hexadecimal characters');
  }
  return {
    origin: origin.origin,
    imageUrl: image.href,
    ...(options.warmSha256 === undefined ? {} : { warmSha256: options.warmSha256 }),
  };
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isCacheHit(observation: Observation): boolean {
  return observation.cacheStatus?.toUpperCase() === 'HIT'
    || (observation.age !== null && /^\d+$/u.test(observation.age) && Number(observation.age) > 0);
}

function directives(response: Response): string[] {
  return (response.headers.get('Cache-Control') ?? '').toLowerCase().split(/,\s*/u);
}

/**
 * Run only against an explicitly selected deployment. Local fetch doubles test
 * this verifier; they cannot prove Cloudflare's native entrypoint cache works.
 * X-Wiki-Image-Cache forwards the image entrypoint's native cache status. The
 * page Response Store's X-Vinext-Cache is never image-hit proof. With
 * `warmSha256`, the image was cached by another deployment: the very first
 * GET must already HIT with those bytes, so a refill that later requests hit
 * cannot pass.
 */
export async function verifyImageCache(
  options: ImageCacheOptions,
  fetcher: Fetch = (request) => fetch(request),
): Promise<Receipt> {
  const receipt: Receipt = { ...options, verified: false, observations: [] };
  async function request(name: string, url: string, init: RequestInit = {}) {
    const response = await fetcher(new Request(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    })).catch((error: unknown) => { throw new Error(`${name}: network request failed`, { cause: error }); });
    const observation: Observation = {
      name,
      status: response.status,
      imageCacheStatus: response.headers.get('X-Wiki-Image-Cache'),
      cacheStatus: response.headers.get('CF-Cache-Status'),
      age: response.headers.get('Age'),
      colo: response.headers.get('CF-Ray')?.match(/-([A-Z]{3})$/u)?.[1] ?? null,
    };
    receipt.observations.push(observation);
    return { response, observation };
  }

  async function image(name: string, headers?: HeadersInit) {
    const result = await request(name, options.imageUrl, { headers });
    const { response } = result;
    ensure(response.status === 200, `${name}: expected image status 200`);
    const policy = directives(response);
    ensure(policy.includes('public') && policy.includes('immutable')
      && !policy.includes('private') && !policy.includes('no-store'), `${name}: expected public immutable image`);
    ensure(response.headers.get('Content-Type')?.split(';')[0]?.trim() === 'image/webp', `${name}: expected image/webp`);
    ensure(!response.headers.has('Set-Cookie'), `${name}: public image must not set cookies`);
    const body = new Uint8Array(await response.arrayBuffer());
    ensure(body.length > 12 && Buffer.from(body.subarray(0, 4)).toString() === 'RIFF'
      && Buffer.from(body.subarray(8, 12)).toString() === 'WEBP', `${name}: invalid WebP bytes`);
    const observed = { ...result.observation, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
    receipt.observations[receipt.observations.length - 1] = observed;
    return observed;
  }

  try {
    const images: Observation[] = [];
    for (let index = 0; index < 3; index += 1) images.push(await image(`image-get-${index + 1}`));
    images.push(await image('image-invalid-credentials', INVALID_CREDENTIALS));
    ensure(images.every((item) => item.sha256 === images[0]!.sha256), 'Image bytes changed between requests or with invalid credentials');

    for (const method of ['HEAD', 'POST']) {
      const { response } = await request(`image-${method.toLowerCase()}`, options.imageUrl, { method });
      ensure(response.status === 405 && response.headers.get('Allow') === 'GET'
        && directives(response).includes('no-store'), `${method}: expected no-store 405 with Allow: GET`);
      await response.body?.cancel();
    }
    for (const parameter of ['w', 'q']) {
      const invalid = new URL(options.imageUrl);
      invalid.searchParams.set(parameter, '1');
      const { response } = await request(`image-invalid-${parameter}`, invalid.href);
      ensure(response.status === 400 && directives(response).includes('no-store'), `${parameter}: expected no-store 400`);
      await response.body?.cancel();
    }
    for (const credentials of [false, true]) {
      const name = credentials ? 'session-invalid-credentials' : 'session-anonymous';
      const { response, observation } = await request(name, `${options.origin}/api/auth/session`, {
        headers: credentials ? INVALID_CREDENTIALS : undefined,
      });
      ensure(response.status === 200, `${name}: expected status 200`);
      const policy = directives(response);
      ensure(policy.includes('no-store') && !policy.includes('public') && !isCacheHit(observation), `${name}: session must remain no-store and uncached`);
      const body: unknown = await response.json().catch((error: unknown) => {
        throw new Error(`${name}: session response is not JSON`, { cause: error });
      });
      const session = decodeAuthSessionResponse(body);
      ensure(session?.authenticated === false
        && session.reason === (credentials ? 'session-invalid' : 'cookie-missing'), `${name}: unexpected anonymous authentication result`);
    }

    const plain = images.slice(0, 3);
    if (options.warmSha256 !== undefined) {
      ensure(plain[0]!.imageCacheStatus?.toUpperCase() === 'HIT',
        'Warm entry unverified: the first GET did not report X-Wiki-Image-Cache: HIT');
      ensure(plain[0]!.sha256 === options.warmSha256, 'Warm entry unverified: the first GET returned other bytes than the warm digest');
    }
    ensure(plain[0]!.colo && plain.every((item) => item.colo === plain[0]!.colo), 'Cache hit unverified: repeated requests did not report the same Cloudflare POP');
    ensure(plain.slice(1).some((item) => item.imageCacheStatus?.toUpperCase() === 'HIT'),
      'Cache hit unverified: no subsequent GET reported X-Wiki-Image-Cache: HIT; outer cache headers and X-Vinext-Cache are not image entrypoint evidence');
    receipt.verified = true;
  } catch (error) {
    receipt.error = error instanceof Error ? error.message : 'Image cache verification failed';
  }
  return receipt;
}

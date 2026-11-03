import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  LATEST_CACHE_CONTROL,
  type ScriptChannel,
} from '../release/script-release-manifest';

export const DEFAULT_SCRIPT_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';

const DEFAULT_VERIFICATION_DELAYS_MS = [0, 500, 1_000, 2_000, 4_000, 8_000] as const;

const cloudflareApiErrorSchema = z.object({
  code: z.union([z.number(), z.string()]).optional(),
  message: z.string().optional(),
});

const cloudflarePurgeResponseSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareApiErrorSchema).default([]),
});

type PublishedLatestAsset = {
  relativePath: string;
  bytes: Buffer;
  contentType: string;
};

type PublishedLatestPackage = {
  assetOrigin: string;
  channel: ScriptChannel;
  files: readonly PublishedLatestAsset[];
};

export type VerifyPublishedLatestPackage = (
  packageToVerify: PublishedLatestPackage,
) => Promise<void>;

type FetchPublicAsset = (url: string) => Promise<Response>;

export function createCloudflarePurgePrefix(
  assetOrigin: string,
  channel: ScriptChannel,
): string {
  const url = new URL(`/scripts/${channel}/latest/`, `${assetOrigin.replace(/\/+$/u, '')}/`);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Cloudflare purge requires an HTTP asset origin: ${assetOrigin}`);
  }
  return `${url.host}${url.pathname}`;
}

export async function verifyPublishedLatestPackage({
  assetOrigin,
  channel,
  files,
  fetchAsset = defaultFetchPublicAsset,
  retryDelaysMs = DEFAULT_VERIFICATION_DELAYS_MS,
  wait = waitFor,
}: PublishedLatestPackage & {
  fetchAsset?: FetchPublicAsset;
  retryDelaysMs?: readonly number[];
  wait?: (delayMs: number) => Promise<void>;
}): Promise<void> {
  if (retryDelaysMs.length === 0) {
    throw new Error('Public latest verification requires at least one attempt');
  }

  let lastError: unknown;
  for (const delayMs of retryDelaysMs) {
    if (delayMs > 0) await wait(delayMs);
    try {
      await verifyPublishedLatestPackageOnce({
        assetOrigin,
        channel,
        files,
        fetchAsset,
      });
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(
    `Published scripts/${channel}/latest failed public verification after ${retryDelaysMs.length} attempts`,
    { cause: lastError },
  );
}

export function assertCloudflarePurgeSucceeded({
  ok,
  status,
  statusText,
  body,
}: {
  ok: boolean;
  status: number;
  statusText: string;
  body: string;
}): void {
  let result: z.infer<typeof cloudflarePurgeResponseSchema>;
  try {
    result = decodeCloudflarePurgeResponseJson(body);
  } catch (error) {
    throw new Error(`Cloudflare purge failed: ${status} ${statusText}`, { cause: error });
  }
  if (ok && result.success) return;

  const details = result.errors
    .map(({ code, message }) => [code, message].filter((part) => part !== undefined).join(': '))
    .filter(Boolean)
    .join('; ');
  throw new Error(
    `Cloudflare purge failed: ${status} ${statusText}${details ? ` (${details})` : ''}`,
  );
}

function decodeCloudflarePurgeResponseJson(source: string): z.infer<
  typeof cloudflarePurgeResponseSchema
> {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error('Cloudflare purge returned unreadable JSON', { cause: error });
  }

  const decoded = cloudflarePurgeResponseSchema.safeParse(value);
  if (!decoded.success) {
    throw new Error('Cloudflare purge returned an invalid response', { cause: decoded.error });
  }
  return decoded.data;
}

async function verifyPublishedLatestPackageOnce({
  assetOrigin,
  channel,
  files,
  fetchAsset,
}: PublishedLatestPackage & {
  fetchAsset: FetchPublicAsset;
}): Promise<void> {
  for (const file of files) {
    const url = publicLatestAssetUrl(assetOrigin, channel, file.relativePath);
    const response = await fetchAsset(url);
    if (!response.ok) {
      throw new Error(`Public latest asset is unavailable: ${url} (${response.status})`);
    }

    assertLatestCacheControl(url, response.headers.get('cache-control'));
    assertContentType(url, response.headers.get('content-type'), file.contentType);

    const actualBytes = Buffer.from(await response.arrayBuffer());
    if (!actualBytes.equals(file.bytes)) {
      throw new Error(
        `Public latest asset mismatch: ${url} `
        + `(expected sha256 ${sha256(file.bytes)}, received ${sha256(actualBytes)})`,
      );
    }
  }
}

function publicLatestAssetUrl(
  assetOrigin: string,
  channel: ScriptChannel,
  relativePath: string,
): string {
  const base = new URL(`/scripts/${channel}/latest/`, `${assetOrigin.replace(/\/+$/u, '')}/`);
  const url = new URL(relativePath, base);
  if (!url.href.startsWith(base.href)) {
    throw new Error(`Public latest asset path escaped its package: ${relativePath}`);
  }
  return url.href;
}

function assertLatestCacheControl(url: string, actual: string | null): void {
  const expectedDirectives = normalizeCacheControl(LATEST_CACHE_CONTROL);
  const actualDirectives = normalizeCacheControl(actual ?? '');
  if (
    expectedDirectives.length !== actualDirectives.length
    || expectedDirectives.some((directive, index) => directive !== actualDirectives[index])
  ) {
    throw new Error(
      `Public latest asset has unsafe Cache-Control: ${url} `
      + `(expected "${LATEST_CACHE_CONTROL}", received "${actual ?? ''}")`,
    );
  }
}

function normalizeCacheControl(value: string): string[] {
  return value
    .split(',')
    .map((directive) => directive.trim())
    .filter(Boolean)
    .map((directive) => {
      const separator = directive.indexOf('=');
      if (separator === -1) return directive.toLowerCase();
      const name = directive.slice(0, separator).trim().toLowerCase();
      const rawValue = directive.slice(separator + 1).trim();
      const normalizedValue = rawValue.startsWith('"') && rawValue.endsWith('"')
        ? rawValue.slice(1, -1)
        : rawValue;
      return `${name}=${normalizedValue.toLowerCase()}`;
    })
    .sort();
}

function assertContentType(url: string, actual: string | null, expected: string): void {
  const actualMediaType = actual?.split(';', 1)[0]?.trim().toLowerCase();
  const expectedMediaType = expected.split(';', 1)[0]?.trim().toLowerCase();
  if (actualMediaType !== expectedMediaType) {
    throw new Error(
      `Public latest asset has unexpected Content-Type: ${url} `
      + `(expected ${expectedMediaType}, received ${actualMediaType ?? 'missing'})`,
    );
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function defaultFetchPublicAsset(url: string): Promise<Response> {
  return fetch(url, { redirect: 'error' });
}

function waitFor(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

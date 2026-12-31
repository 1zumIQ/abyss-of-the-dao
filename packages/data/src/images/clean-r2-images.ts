import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { catalogDataPackageRoot } from '@daoyuan/data/paths';
import { IMAGE_BUCKET, IMAGE_NAMESPACE, type ImageAssetManifest } from '@daoyuan/data/image-manifest';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { boundedRequest } from './remote-request';

const execFileAsync = promisify(execFile);

type Environment = Readonly<Record<string, string | undefined>>;

const IMAGE_DIRECTORY_ROOT = 'characters/images';
const CLOUDFLARE_API_BASE_URL = 'https://api.cloudflare.com/client/v4';

const trimmedNonEmptyStringSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));
const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const wranglerTokenSchema = z.object({
  token: trimmedNonEmptyStringSchema.optional(),
  value: trimmedNonEmptyStringSchema.optional(),
});
const wranglerAccountSchema = z.object({
  id: accountIdSchema,
  name: trimmedNonEmptyStringSchema,
});
const wranglerWhoAmISchema = z.object({
  loggedIn: z.literal(true),
  accounts: z.array(wranglerAccountSchema).min(1),
});
const cloudflareErrorSchema = z.object({
  code: z.number().optional(),
  message: z.string(),
});
const r2ObjectSchema = z.object({
  key: z.string().min(1),
});
const r2ObjectListResponseSchema = z.object({
  success: z.literal(true),
  errors: z.array(cloudflareErrorSchema).optional(),
  result: z.array(r2ObjectSchema),
  result_info: z.object({
    cursor: z.string().optional(),
    is_truncated: z.boolean().optional(),
  }).optional(),
});
const r2ObjectDeleteResponseSchema = z.object({
  success: z.literal(true),
  errors: z.array(cloudflareErrorSchema).optional(),
  result: z.unknown().optional(),
});
const cloudflareFailureSchema = z.object({
  success: z.literal(false),
  errors: z.array(cloudflareErrorSchema).default([]),
});

export interface ImageCleanupPlan {
  directory: string;
  referencedKeys: string[];
  unusedKeys: string[];
}

export interface CleanUnusedImageAssetsOptions {
  manifest: ImageAssetManifest;
  directory?: string;
  apply?: boolean;
  listObjects: (directory: string) => Promise<readonly string[]>;
  deleteObject: (key: string) => Promise<void>;
}

export interface ImageCleanupResult extends ImageCleanupPlan {
  deletedKeys: string[];
}

function isWithinImageDirectoryRoot(directory: string): boolean {
  return directory === IMAGE_DIRECTORY_ROOT
    || directory.startsWith(`${IMAGE_DIRECTORY_ROOT}/`);
}

export function normalizeImageCleanupDirectory(value: string): string {
  const directory = value.trim().replace(/\/+$/u, '');
  if (
    !directory
    || directory.startsWith('/')
    || directory.includes('\\')
    || directory.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new Error(`Invalid image cleanup directory: ${value}`);
  }
  if (!isWithinImageDirectoryRoot(directory)) {
    throw new Error(
      `Image cleanup directory must be ${IMAGE_DIRECTORY_ROOT} or one of its descendants`,
    );
  }
  return directory;
}

function isImmediateChildKey(key: string, directory: string): boolean {
  const prefix = `${directory}/`;
  if (!key.startsWith(prefix)) return false;
  const basename = key.slice(prefix.length);
  return basename.length > 0 && !basename.includes('/');
}

function manifestKeys(manifest: ImageAssetManifest): Set<string> {
  return new Set(
    Object.values(manifest.entries).flatMap((entry) => (
      Object.values(entry.variants).map((variant) => variant.key)
    )),
  );
}

export function createImageCleanupPlan({
  manifest,
  directory: rawDirectory = IMAGE_NAMESPACE,
  objectKeys,
}: {
  manifest: ImageAssetManifest;
  directory?: string;
  objectKeys: readonly string[];
}): ImageCleanupPlan {
  const directory = normalizeImageCleanupDirectory(rawDirectory);
  const referenced = manifestKeys(manifest);
  const immediateKeys = [...new Set(
    objectKeys.filter((key) => isImmediateChildKey(key, directory)),
  )].sort((left, right) => left.localeCompare(right));

  return {
    directory,
    referencedKeys: immediateKeys.filter((key) => referenced.has(key)),
    unusedKeys: immediateKeys.filter((key) => !referenced.has(key)),
  };
}

export function cleanUnusedImageAssets({
  manifest,
  directory = IMAGE_NAMESPACE,
  apply = false,
  listObjects,
  deleteObject,
}: CleanUnusedImageAssetsOptions): Promise<ImageCleanupResult> {
  return runPromise(Effect.gen(function* () {
    const normalizedDirectory = normalizeImageCleanupDirectory(directory);
    const plan = createImageCleanupPlan({
      manifest,
      directory: normalizedDirectory,
      objectKeys: yield* portStep(() => listObjects(normalizedDirectory)),
    });

    if (!apply) return { ...plan, deletedKeys: [] };

    for (const key of plan.unusedKeys) {
      yield* portStep(() => deleteObject(key));
    }

    const remainingKeys = new Set(
      (yield* portStep(() => listObjects(normalizedDirectory)))
        .filter((key) => isImmediateChildKey(key, normalizedDirectory)),
    );
    const failedKeys = plan.unusedKeys.filter((key) => remainingKeys.has(key));
    if (failedKeys.length > 0) {
      return yield* Effect.fail(new Error(
        `R2 image cleanup verification failed; objects still exist:\n${failedKeys.join('\n')}`,
      ));
    }

    return { ...plan, deletedKeys: plan.unusedKeys };
  }));
}

const readWranglerJson = Effect.fn('data.read-wrangler-json')(function* (
  command: 'auth-token' | 'whoami',
  environment: Environment,
): Effect.fn.Return<unknown, unknown> {
  const args = command === 'auth-token'
    ? ['exec', 'wrangler', 'auth', 'token', '--json']
    : ['exec', 'wrangler', 'whoami', '--json'];
  const { stdout } = yield* portStep(() => execFileAsync('pnpm', args, {
    cwd: catalogDataPackageRoot,
    env: { ...environment } as NodeJS.ProcessEnv,
  }));
  return JSON.parse(stdout) as unknown;
});

const readWranglerAuthToken = Effect.fn('data.read-wrangler-auth-token')(function* (environment: Environment): Effect.fn.Return<string, unknown> {
  const parsed = wranglerTokenSchema.parse((yield* readWranglerJson('auth-token', environment)));
  const token = parsed.token ?? parsed.value;
  if (!token) return yield* Effect.fail(new Error('Unable to read Wrangler auth token'));
  return token;
});

const resolveCloudflareAccountId = Effect.fn('data.resolve-cloudflare-account-id')(function* (
  environment: Environment,
): Effect.fn.Return<string, unknown> {
  const configuredAccountId = environment.CLOUDFLARE_ACCOUNT_ID;
  if (configuredAccountId) return accountIdSchema.parse(configuredAccountId);

  const { accounts } = wranglerWhoAmISchema.parse((yield* readWranglerJson('whoami', environment)));
  if (accounts.length !== 1) {
    return yield* Effect.fail(new Error(
      'Wrangler has access to multiple Cloudflare accounts; set CLOUDFLARE_ACCOUNT_ID',
    ));
  }
  return accounts[0]!.id;
});

function encodeObjectKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

const decodeCloudflareResponse = Effect.fn('data.decode-cloudflare-response')(function* (
  response: Response,
  operation: string,
): Effect.fn.Return<unknown, unknown> {
  const value = (yield* portStep(() => response.json())) as unknown;
  const failure = cloudflareFailureSchema.safeParse(value);
  if (!response.ok || failure.success) {
    const details = failure.success && failure.data.errors.length > 0
      ? failure.data.errors.map((error) => error.message).join('; ')
      : `${response.status} ${response.statusText}`;
    return yield* Effect.fail(new Error(`${operation} failed: ${details}`));
  }
  return value;
});

/**
 * `fetch` under the exchange's signal, so the deadline that aborts it also
 * cancels the reading of its body.
 */
function fetchStep(input: string | URL, init: RequestInit): Effect.Effect<Response, unknown> {
  return portStep(() => fetch(input, init));
}

function cloudflareExchange(response: Effect.Effect<Response, unknown>, operation: string): Effect.Effect<unknown, unknown> {
  return Effect.flatMap(response, (received) => decodeCloudflareResponse(received, operation));
}

/** Bounds each R2 API exchange, the reading of its body included. */
const R2_REQUEST_TIMEOUT_MS = 30_000;

/** The R2 object client cleanup lists and deletes through, authenticated like Wrangler. */
export function createImageCleanupR2Client({
  environment,
}: {
  environment: Environment;
}): Promise<ReturnType<typeof createR2Client>> {
  return runPromise(Effect.gen(function* () {
    const [accountId, token] = yield* Effect.all([
      resolveCloudflareAccountId(environment),
      readWranglerAuthToken(environment),
    ], { concurrency: 'unbounded' });
    return createR2Client({ accountId, token });
  }));
}

function createR2Client({
  accountId,
  token,
}: {
  accountId: string;
  token: string;
}) {
  const objectsUrl = `${
    CLOUDFLARE_API_BASE_URL
  }/accounts/${accountId}/r2/buckets/${encodeURIComponent(IMAGE_BUCKET)}/objects`;
  const headers = { Authorization: `Bearer ${token}` };

  return {
    listObjects(directory: string): Promise<string[]> {
      return runPromise(Effect.gen(function* () {
        const keys: string[] = [];
        let cursor: string | undefined;
        do {
          const url = new URL(objectsUrl);
          url.searchParams.set('prefix', `${directory}/`);
          url.searchParams.set('delimiter', '/');
          url.searchParams.set('per_page', '1000');
          if (cursor) url.searchParams.set('cursor', cursor);

          const operation = `Failed to list R2 directory ${directory}`;
          const page = r2ObjectListResponseSchema.parse(yield* boundedRequest(
            `Listing R2 directory ${directory}`,
            R2_REQUEST_TIMEOUT_MS,
            (signal) => runPromise(cloudflareExchange(fetchStep(url, { headers, signal }), operation), { signal }),
          ));
          keys.push(...page.result.map((object) => object.key));
          cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined;
          if (page.result_info?.is_truncated && !cursor) {
            return yield* Effect.fail(new Error('R2 object listing was truncated without a continuation cursor'));
          }
        } while (cursor);
        return keys;
      }));
    },

    deleteObject(key: string): Promise<void> {
      return runPromise(boundedRequest(
        `Deleting R2 object ${key}`,
        R2_REQUEST_TIMEOUT_MS,
        (signal) => runPromise(cloudflareExchange(
          fetchStep(`${objectsUrl}/${encodeObjectKey(key)}`, { method: 'DELETE', headers, signal }),
          `Failed to delete R2 object ${key}`,
        ), { signal }),
      ).pipe(Effect.map((value) => {
        r2ObjectDeleteResponseSchema.parse(value);
      })));
    },
  };
}

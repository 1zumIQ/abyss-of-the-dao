import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import pc from 'picocolors';
import { z } from 'zod';

import { catalogDataPackageRoot, catalogDataPath } from '@daoyuan/data/paths';
import {
  readImageAssetManifest,
  type ImageAssetManifest,
} from './image-manifest';

const execFileAsync = promisify(execFile);

type Environment = Readonly<Record<string, string | undefined>>;

const DEFAULT_BUCKET = 'daoyuan';
export const DEFAULT_IMAGE_CLEANUP_DIRECTORY = 'characters/images/v1';
const DEFAULT_DIRECTORY = DEFAULT_IMAGE_CLEANUP_DIRECTORY;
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

/** The checked-in manifest whose keys cleanup retains. */
export const IMAGE_ASSET_CLEANUP_MANIFEST_PATH = catalogDataPath('data', 'catalog', 'image-assets.json');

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
  directory: rawDirectory = DEFAULT_DIRECTORY,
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

export async function cleanUnusedImageAssets({
  manifest,
  directory = DEFAULT_DIRECTORY,
  apply = false,
  listObjects,
  deleteObject,
}: CleanUnusedImageAssetsOptions): Promise<ImageCleanupResult> {
  const normalizedDirectory = normalizeImageCleanupDirectory(directory);
  const plan = createImageCleanupPlan({
    manifest,
    directory: normalizedDirectory,
    objectKeys: await listObjects(normalizedDirectory),
  });

  if (!apply) return { ...plan, deletedKeys: [] };

  for (const key of plan.unusedKeys) {
    await deleteObject(key);
  }

  const remainingKeys = new Set(
    (await listObjects(normalizedDirectory))
      .filter((key) => isImmediateChildKey(key, normalizedDirectory)),
  );
  const failedKeys = plan.unusedKeys.filter((key) => remainingKeys.has(key));
  if (failedKeys.length > 0) {
    throw new Error(
      `R2 image cleanup verification failed; objects still exist:\n${failedKeys.join('\n')}`,
    );
  }

  return { ...plan, deletedKeys: plan.unusedKeys };
}

async function readWranglerJson(
  command: 'auth-token' | 'whoami',
  environment: Environment,
): Promise<unknown> {
  const args = command === 'auth-token'
    ? ['exec', 'wrangler', 'auth', 'token', '--json']
    : ['exec', 'wrangler', 'whoami', '--json'];
  const { stdout } = await execFileAsync('pnpm', args, {
    cwd: catalogDataPackageRoot,
    env: { ...environment } as NodeJS.ProcessEnv,
  });
  return JSON.parse(stdout) as unknown;
}

async function readWranglerAuthToken(environment: Environment): Promise<string> {
  const parsed = wranglerTokenSchema.parse(await readWranglerJson('auth-token', environment));
  const token = parsed.token ?? parsed.value;
  if (!token) throw new Error('Unable to read Wrangler auth token');
  return token;
}

async function resolveCloudflareAccountId(
  explicitAccountId: string | undefined,
  environment: Environment,
): Promise<string> {
  const configuredAccountId = explicitAccountId ?? environment.CLOUDFLARE_ACCOUNT_ID;
  if (configuredAccountId) return accountIdSchema.parse(configuredAccountId);

  const { accounts } = wranglerWhoAmISchema.parse(await readWranglerJson('whoami', environment));
  if (accounts.length !== 1) {
    throw new Error(
      'Wrangler has access to multiple Cloudflare accounts; pass --account-id explicitly',
    );
  }
  return accounts[0]!.id;
}

function encodeObjectKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

async function decodeCloudflareResponse(
  response: Response,
  operation: string,
): Promise<unknown> {
  const value = await response.json() as unknown;
  const failure = cloudflareFailureSchema.safeParse(value);
  if (!response.ok || failure.success) {
    const details = failure.success && failure.data.errors.length > 0
      ? failure.data.errors.map((error) => error.message).join('; ')
      : `${response.status} ${response.statusText}`;
    throw new Error(`${operation} failed: ${details}`);
  }
  return value;
}

/** The R2 object client cleanup lists and deletes through, authenticated like Wrangler. */
export async function createImageCleanupR2Client({
  accountId: explicitAccountId,
  bucket = DEFAULT_BUCKET,
  environment,
}: {
  accountId?: string;
  bucket?: string;
  environment: Environment;
}): Promise<ReturnType<typeof createR2Client>> {
  const [accountId, token] = await Promise.all([
    resolveCloudflareAccountId(explicitAccountId, environment),
    readWranglerAuthToken(environment),
  ]);
  return createR2Client({ accountId, bucket, token });
}

function createR2Client({
  accountId,
  bucket,
  token,
}: {
  accountId: string;
  bucket: string;
  token: string;
}) {
  const objectsUrl = `${
    CLOUDFLARE_API_BASE_URL
  }/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/objects`;
  const headers = { Authorization: `Bearer ${token}` };

  return {
    async listObjects(directory: string): Promise<string[]> {
      const keys: string[] = [];
      let cursor: string | undefined;
      do {
        const url = new URL(objectsUrl);
        url.searchParams.set('prefix', `${directory}/`);
        url.searchParams.set('delimiter', '/');
        url.searchParams.set('per_page', '1000');
        if (cursor) url.searchParams.set('cursor', cursor);

        const response = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(30_000),
        });
        const page = r2ObjectListResponseSchema.parse(
          await decodeCloudflareResponse(response, `Failed to list R2 directory ${directory}`),
        );
        keys.push(...page.result.map((object) => object.key));
        cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined;
        if (page.result_info?.is_truncated && !cursor) {
          throw new Error('R2 object listing was truncated without a continuation cursor');
        }
      } while (cursor);
      return keys;
    },

    async deleteObject(key: string): Promise<void> {
      const response = await fetch(`${objectsUrl}/${encodeObjectKey(key)}`, {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      r2ObjectDeleteResponseSchema.parse(
        await decodeCloudflareResponse(response, `Failed to delete R2 object ${key}`),
      );
    },
  };
}

interface ImageCleanupArgs {
  accountId?: string;
  apply: boolean;
  bucket: string;
  directory: string;
  help: boolean;
}

export function parseImageCleanupArgs(argv: string[]): ImageCleanupArgs {
  const args: ImageCleanupArgs = {
    apply: false,
    bucket: DEFAULT_BUCKET,
    directory: DEFAULT_DIRECTORY,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--apply') args.apply = true;
    else if (argument === '--help' || argument === '-h') args.help = true;
    else if (argument === '--account-id' || argument === '--bucket' || argument === '--directory') {
      const value = argv[index + 1];
      if (!value) throw new Error(`Missing value for ${argument}`);
      index += 1;
      if (argument === '--account-id') args.accountId = accountIdSchema.parse(value);
      else if (argument === '--bucket') args.bucket = trimmedNonEmptyStringSchema.parse(value);
      else args.directory = normalizeImageCleanupDirectory(value);
    } else if (argument?.startsWith('--account-id=')) {
      args.accountId = accountIdSchema.parse(argument.slice('--account-id='.length));
    } else if (argument?.startsWith('--bucket=')) {
      args.bucket = trimmedNonEmptyStringSchema.parse(argument.slice('--bucket='.length));
    } else if (argument?.startsWith('--directory=')) {
      args.directory = normalizeImageCleanupDirectory(argument.slice('--directory='.length));
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return args;
}

function printImageCleanupHelp(): void {
  console.log(`
${pc.bold('Usage:')}
  pnpm sync:image:clean [options]

${pc.bold('Options:')}
  --apply                 Delete unused objects and verify the result (default: dry run)
  --directory <prefix>    Clean only direct children (default: ${DEFAULT_DIRECTORY})
  --bucket <name>         R2 bucket (default: ${DEFAULT_BUCKET})
  --account-id <id>       Cloudflare account ID (auto-detected when unambiguous)
  -h, --help              Show this help

Apply cleanup only after the Catalog artifacts built from the current image-assets.json are deployed.
`);
}

async function main(): Promise<void> {
  let args: ImageCleanupArgs;
  try {
    args = parseImageCleanupArgs(process.argv.slice(2));
  } catch (error) {
    console.error(pc.red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    printImageCleanupHelp();
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    printImageCleanupHelp();
    return;
  }

  const client = await createImageCleanupR2Client({
    accountId: args.accountId,
    bucket: args.bucket,
    environment: process.env,
  });
  const result = await cleanUnusedImageAssets({
    manifest: readImageAssetManifest(IMAGE_ASSET_CLEANUP_MANIFEST_PATH),
    directory: args.directory,
    apply: args.apply,
    listObjects: client.listObjects,
    deleteObject: client.deleteObject,
  });

  const prefix = args.apply ? '[sync:image:clean]' : '[sync:image:clean] dry run:';
  console.log(
    `${prefix} ${result.referencedKeys.length} referenced, ${
      result.unusedKeys.length
    } unused, ${result.deletedKeys.length} deleted in ${result.directory}/`,
  );
  for (const key of result.unusedKeys) {
    console.log(args.apply ? pc.red(`- ${key}`) : pc.yellow(`- ${key}`));
  }
  if (!args.apply && result.unusedKeys.length > 0) {
    console.log(pc.yellow('Run again with --apply to delete these objects.'));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

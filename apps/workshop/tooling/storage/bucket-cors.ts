import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';

const execFileAsync = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, '../..');
const wranglerPath = resolve(projectRoot, 'node_modules/.bin/wrangler');

const bucketCorsTargetSchema = z.enum(['preview', 'production']);
export type BucketCorsTarget = z.infer<typeof bucketCorsTargetSchema>;
export type BucketCorsScope = 'private' | 'public';

/** The target account's Cloudflare credentials, as each environment file holds them. */
export const cloudflareCredentialsSchema = z.object({
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/u),
  CLOUDFLARE_API_TOKEN: z.string().min(1),
});

const workshopBrowserOrigins = Object.freeze({
  preview: Object.freeze([
    'https://preview.daoyuan.mayuworld.com',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://localhost:3001',
  ]),
  production: Object.freeze([
    'https://daoyuan.mayuworld.com',
  ]),
} as const);

const corsRuleSchema = z.strictObject({
  allowed: z.strictObject({
    methods: z.array(z.string().min(1)).min(1),
    origins: z.array(z.string().min(1)).min(1),
    headers: z.array(z.string().min(1)).min(1).optional(),
  }),
  exposeHeaders: z.array(z.string().min(1)).min(1).optional(),
  maxAgeSeconds: z.number().int().positive().optional(),
});
const corsPolicySchema = z.strictObject({
  rules: z.array(corsRuleSchema),
});

export type BucketCorsPolicy = z.infer<typeof corsPolicySchema>;
export type BucketCorsConfiguration = Readonly<{
  bucketName: string;
  origins: readonly string[];
  policy: BucketCorsPolicy;
  scope: BucketCorsScope;
  target: BucketCorsTarget;
}>;
export type BucketCorsDependencies = Readonly<{
  readPolicy(): Promise<BucketCorsPolicy>;
  applyPolicy(policy: BucketCorsPolicy): Promise<void>;
  log(message: string): void;
}>;

export function workshopBucketCorsOrigins(
  target: BucketCorsTarget,
): readonly string[] {
  return workshopBrowserOrigins[target];
}

function fingerprint(policy: BucketCorsPolicy): string {
  return JSON.stringify(corsPolicySchema.parse(policy));
}

function parseListValue(value: string): string[] | undefined {
  const normalized = value.trim();
  if (/^\(no .+\)$/u.test(normalized)) return undefined;
  return normalized.split(',').map((item) => item.trim()).filter(Boolean);
}

function stripAnsi(value: string): string {
  return value.replace(/\u001B\[[0-?]*[ -/]*[@-~]/gu, '');
}

export function decodeMissingWranglerCorsPolicy(
  output: string,
): BucketCorsPolicy | undefined {
  return stripAnsi(output).includes(
    'The CORS configuration does not exist. [code: 10059]',
  )
    ? { rules: [] }
    : undefined;
}

export function decodeWranglerCorsList(output: string): BucketCorsPolicy {
  const rules: Array<z.input<typeof corsRuleSchema>> = [];
  let current: z.input<typeof corsRuleSchema> | null = null;

  for (const line of stripAnsi(output).split(/\r?\n/u)) {
    const match = line.match(/^([a-z_]+):\s+(.+)$/u);
    if (!match) continue;
    const [, label, value] = match;
    if (label === 'allowed_origins') {
      const origins = parseListValue(value!);
      if (!origins) throw new Error('Wrangler returned a CORS rule without origins');
      current = { allowed: { origins, methods: [] } };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    if (label === 'allowed_methods') {
      const methods = parseListValue(value!);
      if (!methods) throw new Error('Wrangler returned a CORS rule without methods');
      current.allowed.methods = methods;
    } else if (label === 'allowed_headers') {
      current.allowed.headers = parseListValue(value!);
    } else if (label === 'exposed_headers') {
      current.exposeHeaders = parseListValue(value!);
    } else if (label === 'max_age_seconds') {
      const seconds = Number.parseInt(value!, 10);
      if (Number.isInteger(seconds) && seconds > 0) {
        current.maxAgeSeconds = seconds;
      }
    }
  }

  if (rules.length === 0 && !output.includes('There is no CORS configuration')) {
    throw new Error('Wrangler returned an unreadable CORS policy');
  }
  return corsPolicySchema.parse({ rules });
}

/** A Wrangler process environment holding only the target account's credentials. */
export function wranglerCliEnvironment(
  values: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  const {
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_API_TOKEN: apiToken,
  } = cloudflareCredentialsSchema.parse(values);
  const environment: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(environment)) {
    if (name.startsWith('CLOUDFLARE_')) environment[name] = '';
  }
  return Object.assign(environment, {
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_API_TOKEN: apiToken,
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    WRANGLER_LOG_PATH: join(tmpdir(), 'daoyuan-wrangler-logs'),
  });
}

async function createWranglerDependencies(
  configuration: BucketCorsConfiguration,
): Promise<BucketCorsDependencies> {
  const values = await readCloudflareEnvironment(
    projectRoot,
    configuration.target,
    process.env,
  );
  const environment = wranglerCliEnvironment(values);

  return {
    async readPolicy() {
      try {
        const { stdout } = await execFileAsync(wranglerPath, [
          'r2',
          'bucket',
          'cors',
          'list',
          configuration.bucketName,
        ], {
          cwd: projectRoot,
          encoding: 'utf8',
          env: environment,
        });
        return decodeWranglerCorsList(stdout);
      } catch (error) {
        const stderr = error instanceof Error
          ? (error as Error & { stderr?: unknown }).stderr
          : undefined;
        const absent = typeof stderr === 'string'
          ? decodeMissingWranglerCorsPolicy(stderr)
          : undefined;
        if (absent) return absent;
        throw error;
      }
    },
    async applyPolicy(policy) {
      const temporaryDirectory = await mkdtemp(
        join(tmpdir(), 'daoyuan-workshop-cors-'),
      );
      const policyPath = join(temporaryDirectory, 'cors.json');
      try {
        await writeFile(
          policyPath,
          `${JSON.stringify(corsPolicySchema.parse(policy), null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600 },
        );
        await execFileAsync(wranglerPath, [
          'r2',
          'bucket',
          'cors',
          'set',
          configuration.bucketName,
          '--file',
          policyPath,
          '--force',
        ], {
          cwd: projectRoot,
          encoding: 'utf8',
          env: environment,
        });
      } finally {
        await rm(temporaryDirectory, { recursive: true, force: true });
      }
    },
    log: (message) => console.log(message),
  };
}

function displayTarget(configuration: BucketCorsConfiguration): string {
  return configuration.scope === 'public'
    ? configuration.target
    : `${configuration.scope} ${configuration.target}`;
}

export async function syncBucketCors(
  configuration: BucketCorsConfiguration,
  apply: boolean,
  dependencies?: BucketCorsDependencies,
): Promise<void> {
  const expected = corsPolicySchema.parse(configuration.policy);
  const deps = dependencies ?? await createWranglerDependencies(configuration);
  const current = await deps.readPolicy();
  const allowedOrigins = configuration.origins.join(', ');
  const target = displayTarget(configuration);

  if (fingerprint(current) === fingerprint(expected)) {
    deps.log(
      `CURRENT ${target}: ${configuration.bucketName} allows ${allowedOrigins}`,
    );
    return;
  }

  deps.log(
    `DRIFT ${target}: ${configuration.bucketName} must allow ${allowedOrigins}`,
  );
  if (!apply) {
    deps.log('Dry run only. Re-run with --apply after remote-write authorization.');
    return;
  }

  await deps.applyPolicy(expected);
  const readback = await deps.readPolicy();
  if (fingerprint(readback) !== fingerprint(expected)) {
    throw new Error(
      `Workshop ${configuration.scope} bucket CORS readback does not match ${configuration.target}`,
    );
  }
  deps.log(
    `VERIFIED ${target}: ${configuration.bucketName} allows ${allowedOrigins}`,
  );
}

/** Parses a storage sync command's `<preview|production> [--apply]` arguments. */
export function parseStorageSyncSelection(
  arguments_: readonly string[],
  command: string,
): Readonly<{
  apply: boolean;
  target: BucketCorsTarget;
}> {
  const target = bucketCorsTargetSchema.safeParse(arguments_[0]);
  const apply = arguments_[1] === '--apply';
  if (!target.success || arguments_.length !== (apply ? 2 : 1)) {
    throw new Error(
      `${command} requires preview or production and optional --apply`,
    );
  }
  return { apply, target: target.data };
}

export function isDirectExecution(moduleUrl: string): boolean {
  return Boolean(
    process.argv[1]
    && resolve(process.argv[1]) === fileURLToPath(moduleUrl),
  );
}

/** Runs a storage sync command, reporting any failure through the exit code. */
export async function runStorageSyncCommand(
  command: string,
  arguments_: readonly string[],
  sync: (target: BucketCorsTarget, apply: boolean) => Promise<void>,
): Promise<void> {
  try {
    const { apply, target } = parseStorageSyncSelection(arguments_, command);
    await sync(target, apply);
  } catch (error) {
    console.error(error instanceof Error ? error.message : `${command} failed`);
    process.exitCode = 1;
  }
}

export function runBucketCorsCommand(
  scope: BucketCorsScope,
  arguments_: readonly string[],
  sync: (target: BucketCorsTarget, apply: boolean) => Promise<void>,
): Promise<void> {
  return runStorageSyncCommand(
    `Workshop ${scope} bucket CORS synchronization`,
    arguments_,
    sync,
  );
}

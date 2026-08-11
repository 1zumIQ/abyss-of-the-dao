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

const targetSchema = z.enum(['preview', 'production']);
export type PublicBucketCorsTarget = z.infer<typeof targetSchema>;

const targetConfiguration = Object.freeze({
  preview: Object.freeze({
    bucketName: 'daoyuan-workshop-preview-public',
    origins: Object.freeze([
      // Canonical Preview Workshop origin first; local dev zones follow.
      'https://preview.daoyuan.mayuworld.com',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3001',
      'http://localhost:3001',
    ]),
  }),
  production: Object.freeze({
    bucketName: 'daoyuan-workshop-public',
    origins: Object.freeze([
      'https://daoyuan.mayuworld.com',
    ]),
  }),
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

export type PublicBucketCorsPolicy = z.infer<typeof corsPolicySchema>;

export type PublicBucketCorsDependencies = Readonly<{
  readPolicy(): Promise<PublicBucketCorsPolicy>;
  applyPolicy(policy: PublicBucketCorsPolicy): Promise<void>;
  log(message: string): void;
}>;

export function publicBucketCorsTarget(target: PublicBucketCorsTarget) {
  return Object.freeze({
    target,
    ...targetConfiguration[target],
  });
}

function desiredPolicy(target: PublicBucketCorsTarget): PublicBucketCorsPolicy {
  return Object.freeze({
    rules: [{
      allowed: {
        methods: ['GET'],
        origins: [...publicBucketCorsTarget(target).origins],
      },
    }],
  });
}

function fingerprint(policy: PublicBucketCorsPolicy): string {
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

export function decodeWranglerCorsList(output: string): PublicBucketCorsPolicy {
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

function corsCliEnvironment(
  values: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  const accountId = z.string().regex(/^[a-f0-9]{32}$/u)
    .parse(values.CLOUDFLARE_ACCOUNT_ID);
  const apiToken = z.string().min(1).parse(values.CLOUDFLARE_API_TOKEN);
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
  target: PublicBucketCorsTarget,
): Promise<PublicBucketCorsDependencies> {
  const { bucketName } = publicBucketCorsTarget(target);
  const values = await readCloudflareEnvironment(projectRoot, target, process.env);
  const environment = corsCliEnvironment(values);

  return {
    async readPolicy() {
      const { stdout } = await execFileAsync(wranglerPath, [
        'r2',
        'bucket',
        'cors',
        'list',
        bucketName,
      ], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: environment,
      });
      return decodeWranglerCorsList(stdout);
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
          bucketName,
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

export async function syncPublicBucketCors(
  target: PublicBucketCorsTarget,
  apply: boolean,
  dependencies?: PublicBucketCorsDependencies,
): Promise<void> {
  const configuration = publicBucketCorsTarget(target);
  const expected = desiredPolicy(target);
  const deps = dependencies ?? await createWranglerDependencies(target);
  const current = await deps.readPolicy();
  const allowedOrigins = configuration.origins.join(', ');

  if (fingerprint(current) === fingerprint(expected)) {
    deps.log(
      `CURRENT ${configuration.target}: ${configuration.bucketName} allows ${allowedOrigins}`,
    );
    return;
  }

  deps.log(
    `DRIFT ${configuration.target}: ${configuration.bucketName} must allow ${allowedOrigins}`,
  );
  if (!apply) {
    deps.log('Dry run only. Re-run with --apply after remote-write authorization.');
    return;
  }

  await deps.applyPolicy(expected);
  const readback = await deps.readPolicy();
  if (fingerprint(readback) !== fingerprint(expected)) {
    throw new Error(
      `Workshop public bucket CORS readback does not match ${configuration.target}`,
    );
  }
  deps.log(
    `VERIFIED ${configuration.target}: ${configuration.bucketName} allows ${allowedOrigins}`,
  );
}

function parseSelection(arguments_: readonly string[]): Readonly<{
  apply: boolean;
  target: PublicBucketCorsTarget;
}> {
  const target = targetSchema.safeParse(arguments_[0]);
  const apply = arguments_[1] === '--apply';
  if (!target.success || arguments_.length !== (apply ? 2 : 1)) {
    throw new Error(
      'Public bucket CORS requires preview or production and optional --apply',
    );
  }
  return { apply, target: target.data };
}

async function main(): Promise<void> {
  const { apply, target } = parseSelection(process.argv.slice(2));
  await syncPublicBucketCors(target, apply);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop public bucket CORS synchronization failed',
    );
    process.exitCode = 1;
  });
}

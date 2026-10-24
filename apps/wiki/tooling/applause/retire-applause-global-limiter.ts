import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { formatCliFailure } from '@daoyuan/cli/failure';
import {
  assertNoFlagEquals,
  assertNoRepeatedFlags,
  parseCliOptions,
} from '@daoyuan/cli/parse';
import { Redis } from '@upstash/redis';
import {
  APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
  getApplauseLegacyGlobalLimiterKey,
  retireApplauseLegacyGlobalLimiter,
  type ApplauseGlobalLimiterEnvironment,
  type ApplauseLegacyGlobalLimiterRetirement,
} from '@/modules/catalog/applause/application';

const USAGE = 'Usage: pnpm migrate:applause:global-limiter --environment <development|preview|production> [--apply]';

export type ApplauseGlobalLimiterMigrationOptions = Readonly<{
  apply: boolean;
  environment: ApplauseGlobalLimiterEnvironment;
}>;

export type ApplauseGlobalLimiterMigrationDependencies = Readonly<{
  inspect(key: string): Promise<Readonly<{ value: unknown; pttl: number }>>;
  retire(
    environment: ApplauseGlobalLimiterEnvironment,
  ): Promise<ApplauseLegacyGlobalLimiterRetirement>;
  log(message: string): void;
}>;

function isApplauseEnvironment(
  value: string,
): value is ApplauseGlobalLimiterEnvironment {
  return value === 'development' || value === 'preview' || value === 'production';
}

export function parseApplauseGlobalLimiterMigrationArgs(
  args: readonly string[],
): ApplauseGlobalLimiterMigrationOptions {
  assertNoFlagEquals(args, USAGE);
  assertNoRepeatedFlags(args, USAGE);
  const options = parseCliOptions({
    name: 'migrate:applause:global-limiter',
    args,
    options: ['--apply', '--environment <environment>'],
    unknownError: USAGE,
    missingValueError: USAGE,
  });
  const environment = typeof options.environment === 'string'
    && isApplauseEnvironment(options.environment)
    ? options.environment
    : undefined;
  if (!environment) throw new Error(USAGE);
  return Object.freeze({ apply: options.apply === true, environment });
}

export async function runApplauseGlobalLimiterMigration(
  options: ApplauseGlobalLimiterMigrationOptions,
  dependencies: ApplauseGlobalLimiterMigrationDependencies,
): Promise<void> {
  const key = getApplauseLegacyGlobalLimiterKey(options.environment);
  if (!options.apply) {
    const current = await dependencies.inspect(key);
    const retired = current.value === APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL
      && current.pttl === -1;
    dependencies.log(
      `${key}: ${retired ? 'retirement fence is active' : 'retirement fence requires apply'}`,
    );
    dependencies.log('Dry run only. Re-run with --apply during the documented POST maintenance window.');
    return;
  }

  let result: Awaited<ReturnType<ApplauseGlobalLimiterMigrationDependencies['retire']>>;
  try {
    result = await dependencies.retire(options.environment);
  } catch (cause) {
    // A timed-out or rejected request does not prove the write was not applied.
    throw new Error(
      `${key}: retirement fence is not confirmed and may already be written; `
      + 're-run without --apply to inspect it',
      { cause },
    );
  }
  dependencies.log(`${result.key}: retirement fence verified with PTTL=-1.`);
}

function localEnvironment(): Record<string, string | undefined> {
  let fileEnvironment: Record<string, string | undefined> = {};
  try {
    fileEnvironment = parseEnv(readFileSync(resolve(process.cwd(), '.env.local'), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return { ...fileEnvironment, ...process.env };
}

function redisConfiguration(env: Record<string, string | undefined>): {
  url: string;
  token: string;
} {
  const rawUrl = env.KV_REST_API_URL;
  const token = env.KV_REST_API_TOKEN;
  if (!rawUrl || rawUrl !== rawUrl.trim() || !token || token !== token.trim()) {
    throw new Error('KV_REST_API_URL and KV_REST_API_TOKEN are required');
  }
  const url = new URL(rawUrl);
  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || url.search
    || url.hash
  ) {
    throw new Error('KV_REST_API_URL must be a credential-free HTTPS origin');
  }
  return { url: url.toString().replace(/\/$/u, ''), token };
}

function createDefaultDependencies(): ApplauseGlobalLimiterMigrationDependencies {
  const redis = new Redis({
    ...redisConfiguration(localEnvironment()),
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(5_000),
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  return {
    async inspect(key) {
      const [value, pttl] = await Promise.all([redis.get(key), redis.pttl(key)]);
      return { value, pttl };
    },
    retire: (environment) => retireApplauseLegacyGlobalLimiter(redis, environment),
    log: (message) => console.log(message),
  };
}

async function main(): Promise<void> {
  const options = parseApplauseGlobalLimiterMigrationArgs(process.argv.slice(2));
  await runApplauseGlobalLimiterMigration(options, createDefaultDependencies());
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Applause limiter migration failed'));
    process.exitCode = 1;
  });
}

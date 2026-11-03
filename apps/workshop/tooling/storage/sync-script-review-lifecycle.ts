import { resolve } from 'node:path';

import { z } from 'zod';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import {
  cloudflareCredentialsSchema,
  isDirectExecution,
  runStorageSyncCommand,
  type BucketCorsTarget,
} from './bucket-cors';
import {
  planScriptReviewArtifactsLifecycle,
  scriptReviewArtifactsLifecycleRule,
  type LifecycleRule,
} from './private-bucket-lifecycle';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from './sync-private-bucket-cors';

const projectRoot = resolve(import.meta.dirname, '../..');
const API_BASE_URL = 'https://api.cloudflare.com/client/v4';
const REQUEST_TIMEOUT_MS = 30_000;

export type ScriptReviewLifecycleDependencies = Readonly<{
  readRules(): Promise<readonly unknown[]>;
  writeRules(rules: readonly LifecycleRule[]): Promise<void>;
  log(message: string): void;
}>;

/** What a sync observed: `current`, `drift` left in place, or `applied` and read back. */
export type ScriptReviewLifecycleSyncResult = Readonly<{
  target: BucketCorsTarget;
  bucketName: string;
  ruleId: string;
  state: 'current' | 'drift' | 'applied';
  /** How the bucket differed from the planned rules; absent when current. */
  change?: 'append' | 'replace';
  /** Rules on the bucket after the sync, or planned for it on a dry run. */
  ruleCount: number;
}>;

const envelopeSchema = z.looseObject({
  success: z.boolean(),
  errors: z.array(z.looseObject({ code: z.number().optional(), message: z.string() })).nullish(),
  result: z.unknown().optional(),
});
const lifecycleResultSchema = z.looseObject({ rules: z.array(z.unknown()) });

/**
 * Reads and replaces a bucket's lifecycle rules through the R2 REST API,
 * which, unlike Wrangler's text listing, returns every rule field intact.
 */
export function createCloudflareLifecycleClient({
  accountId,
  bucket,
  token,
  fetch: fetchImplementation = fetch,
}: Readonly<{ accountId: string; bucket: string; token: string; fetch?: typeof fetch }>): Pick<
  ScriptReviewLifecycleDependencies,
  'readRules' | 'writeRules'
> {
  const url = `${API_BASE_URL}/accounts/${encodeURIComponent(accountId)}/r2/buckets/${
    encodeURIComponent(bucket)}/lifecycle`;

  async function request(method: 'GET' | 'PUT', body?: unknown): Promise<unknown> {
    const response = await fetchImplementation(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        // Wrangler sends the catalog check unless forced, so the API refuses
        // rules that conflict with an R2 Data Catalog on the bucket.
        ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'cf-r2-data-catalog-check': 'true' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const parsed = envelopeSchema.safeParse(await response.json().catch(() => null));
    if (!response.ok || !parsed.success || !parsed.data.success) {
      const details = parsed.success && parsed.data.errors?.length
        ? parsed.data.errors.map(({ code, message }) => `${code ?? 'error'}: ${message}`).join('; ')
        : `HTTP ${response.status}${parsed.success ? '' : ', unexpected response body'}`;
      throw new Error(`Cloudflare API ${method} lifecycle of ${bucket} failed: ${details}`);
    }
    return parsed.data.result;
  }

  return {
    async readRules() {
      return lifecycleResultSchema.parse(await request('GET')).rules;
    },
    async writeRules(rules) {
      await request('PUT', { rules });
    },
  };
}

async function createCloudflareDependencies(
  target: BucketCorsTarget,
): Promise<ScriptReviewLifecycleDependencies> {
  const credentials = cloudflareCredentialsSchema.safeParse(
    await readCloudflareEnvironment(projectRoot, target, process.env),
  );
  if (!credentials.success) {
    throw new Error(`The ${target} Cloudflare environment lacks a valid CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN`);
  }
  return {
    ...createCloudflareLifecycleClient({
      accountId: credentials.data.CLOUDFLARE_ACCOUNT_ID,
      bucket: WORKSHOP_PRIVATE_BUCKET_NAMES[target],
      token: credentials.data.CLOUDFLARE_API_TOKEN,
    }),
    log: (message) => console.log(message),
  };
}

function ruleIds(rules: readonly LifecycleRule[]): string {
  return JSON.stringify(rules.map(({ id }) => id));
}

/**
 * Keeps the 90-day expiry rule for Script Review's optional artifacts on a
 * deployment's private bucket. Without `apply` it only reports drift.
 */
export async function syncScriptReviewLifecycle(
  target: BucketCorsTarget,
  apply: boolean,
  dependencies?: ScriptReviewLifecycleDependencies,
): Promise<ScriptReviewLifecycleSyncResult> {
  const deps = dependencies ?? await createCloudflareDependencies(target);
  const plan = planScriptReviewArtifactsLifecycle(await deps.readRules());
  const bucketName = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
  const subject = `${target}: ${bucketName}`;
  const rule = scriptReviewArtifactsLifecycleRule();
  const desired = JSON.stringify(rule);
  const result = (state: ScriptReviewLifecycleSyncResult['state']): ScriptReviewLifecycleSyncResult => ({
    target,
    bucketName,
    ruleId: rule.id,
    state,
    ...plan.change ? { change: plan.change.kind } : {},
    ruleCount: plan.rules.length,
  });

  if (!plan.change) {
    deps.log(`CURRENT ${subject} has ${desired}`);
    return result('current');
  }
  deps.log(plan.change.kind === 'append'
    ? `DRIFT ${subject} would append ${desired} after ${plan.rules.length - 1} preserved rules`
    : `DRIFT ${subject} would replace ${JSON.stringify(plan.change.previous)} with ${desired}`);
  if (!apply) {
    deps.log('Dry run only. Re-run with --apply after remote-write authorization.');
    return result('drift');
  }

  await deps.writeRules(plan.rules);
  // The readback must keep every planned rule, in order, with ours enforced.
  const readback = planScriptReviewArtifactsLifecycle(await deps.readRules());
  if (readback.change || ruleIds(readback.rules) !== ruleIds(plan.rules)) {
    throw new Error(`Script Review lifecycle readback does not match the planned rules for ${subject}`);
  }
  deps.log(`VERIFIED ${subject} has ${desired}`);
  return result('applied');
}

if (isDirectExecution(import.meta.url)) {
  void runStorageSyncCommand(
    'The Script Review lifecycle sync',
    process.argv.slice(2),
    (target, apply) => syncScriptReviewLifecycle(target, apply),
  );
}

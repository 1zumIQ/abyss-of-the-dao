import { CLOUDFLARE_API_URL, readCloudflareEnvelope } from '@daoyuan/cli/cloudflare-api';
import type { CloudflareAccountCredentials, Target } from '@daoyuan/cli/target';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import {
  planScriptReviewArtifactsLifecycle,
  scriptReviewArtifactsLifecycleRule,
  type LifecycleRule,
} from './private-bucket-lifecycle';
import { WORKSHOP_BUCKET_NAMES } from './bucket-names';

const REQUEST_TIMEOUT_MS = 30_000;

export type ScriptReviewLifecycleDependencies = Readonly<{
  readRules(): Promise<readonly unknown[]>;
  writeRules(rules: readonly LifecycleRule[]): Promise<void>;
  log(message: string): void;
}>;

/** What a sync observed: `current`, `drift` left in place, or `applied` and read back. */
export type ScriptReviewLifecycleSyncResult = Readonly<{
  target: Target;
  bucketName: string;
  ruleId: string;
  state: 'current' | 'drift' | 'applied';
  /** How the bucket differed from the planned rules; absent when current. */
  change?: 'append' | 'replace';
  /** Rules on the bucket after the sync, or planned for it on a dry run. */
  ruleCount: number;
}>;

const lifecycleResultSchema = z.looseObject({ rules: z.array(z.unknown()) });

/**
 * Reads and replaces a bucket's lifecycle rules through the R2 REST API,
 * which, unlike Wrangler's text listing, returns every rule field intact.
 */
export function createCloudflareLifecycleClient({
  accountId,
  bucket,
  apiToken,
  fetch: fetchImplementation = fetch,
}: CloudflareAccountCredentials & Readonly<{ bucket: string; fetch?: typeof fetch }>): Pick<
  ScriptReviewLifecycleDependencies,
  'readRules' | 'writeRules'
> {
  const url = `${CLOUDFLARE_API_URL}/accounts/${encodeURIComponent(accountId)}/r2/buckets/${
    encodeURIComponent(bucket)}/lifecycle`;

  async function request(method: 'GET' | 'PUT', body?: unknown): Promise<unknown> {
    const response = await fetchImplementation(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiToken}`,
        // Wrangler sends the catalog check unless forced, so the API refuses
        // rules that conflict with an R2 Data Catalog on the bucket.
        ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'cf-r2-data-catalog-check': 'true' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const failure = (details: string, options?: ErrorOptions) => (
      new Error(`Cloudflare API ${method} lifecycle of ${bucket} failed: ${details}`, options)
    );
    const envelope = await runPromise(readCloudflareEnvelope(response).pipe(
      Effect.mapError((cause) => failure(`HTTP ${response.status}, the response could not be read`, { cause })),
    ));
    if (!response.ok || !envelope?.success) {
      throw failure(envelope?.errors?.length
        ? envelope.errors.map(({ code, message }) => `${code ?? 'error'}: ${message}`).join('; ')
        : `HTTP ${response.status}${envelope ? '' : ', unexpected response body'}`);
    }
    return envelope.result;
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

function ruleIds(rules: readonly LifecycleRule[]): string {
  return JSON.stringify(rules.map(({ id }) => id));
}

/**
 * Keeps the 90-day expiry rule for Script Review's optional artifacts on a
 * deployment's private bucket. Without `apply` it only reports drift.
 */
export async function syncScriptReviewLifecycle(
  target: Target,
  apply: boolean,
  deps: ScriptReviewLifecycleDependencies,
): Promise<ScriptReviewLifecycleSyncResult> {
  const plan = planScriptReviewArtifactsLifecycle(await deps.readRules());
  const bucketName = WORKSHOP_BUCKET_NAMES.private[target];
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

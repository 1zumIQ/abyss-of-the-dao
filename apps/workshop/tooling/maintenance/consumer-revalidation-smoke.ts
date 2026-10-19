import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  workshopDeploymentTargetSchema,
  type WorkshopDeploymentTarget,
} from '../deployment/contracts';
import {
  prepareWorkshopRegistryDeploymentHook,
} from '../deployment/registry-metadata-hook';
import {
  readCloudflareDeploymentInput,
} from '../environment/cloudflare-environment';

const PUBLIC_WORKSHOP_PATH = '/workshop';
const PROBE_INTERVAL_MS = 1_000;
const MAX_WARM_PROBES = 5;
const MAX_REVALIDATION_PROBES = 90;

const cacheStatuses = Object.freeze([
  'HIT',
  'MISS',
  'EXPIRED',
  'STALE',
  'BYPASS',
  'REVALIDATED',
  'UPDATING',
  'DYNAMIC',
  'NONE',
  'UNKNOWN',
  'NONE/UNKNOWN',
] as const);
type CloudflareCacheStatus = typeof cacheStatuses[number];

const knownCacheStatuses = new Set<string>(cacheStatuses);
const uncacheableStatuses = new Set<CloudflareCacheStatus>([
  'BYPASS',
  'DYNAMIC',
  'NONE',
  'UNKNOWN',
  'NONE/UNKNOWN',
]);
const invalidationStatuses = new Set<CloudflareCacheStatus>([
  'MISS',
  'EXPIRED',
]);

export type WorkshopConsumerCacheProbe = Readonly<{
  cacheStatus: CloudflareCacheStatus;
  ray: string;
}>;

export type WorkshopConsumerRevalidationSmokeResult = Readonly<{
  url: string;
  colo: string;
  baseline: WorkshopConsumerCacheProbe;
  invalidation: WorkshopConsumerCacheProbe;
  refill: WorkshopConsumerCacheProbe;
}>;

type WorkshopConsumerRevalidationSmokeInput = Readonly<{
  publicSiteOrigin: string;
  representation?: 'html' | 'rsc';
  publish: () => Promise<void>;
  fetchImplementation?: typeof fetch;
  wait?: (milliseconds: number) => Promise<void>;
}>;

type LocatedWorkshopConsumerCacheProbe = WorkshopConsumerCacheProbe & Readonly<{
  colo: string;
}>;

function smokeFailure(reason: string, cause?: unknown): Error {
  return new Error(
    `Workshop consumer revalidation smoke ${reason}`,
    cause === undefined ? undefined : { cause },
  );
}

function publicWorkshopUrl(publicSiteOrigin: string, representation: 'html' | 'rsc'): URL {
  let origin: URL;
  try {
    origin = new URL(publicSiteOrigin);
  } catch (error) {
    throw smokeFailure('has an invalid public site origin', error);
  }
  if (
    origin.protocol !== 'https:'
    || origin.origin !== publicSiteOrigin
    || origin.username !== ''
    || origin.password !== ''
  ) {
    throw smokeFailure('has an invalid public site origin');
  }
  const url = new URL(PUBLIC_WORKSHOP_PATH, origin);
  if (representation === 'rsc') url.search = '?_rsc';
  return url;
}

async function rejectProbe(response: Response, reason: string): Promise<never> {
  await response.body?.cancel().catch(() => undefined);
  throw smokeFailure(`rejected the public probe: ${reason}`);
}

function parseCacheStatus(value: string | null): CloudflareCacheStatus | null {
  const normalized = value?.trim().toUpperCase();
  return normalized && knownCacheStatuses.has(normalized)
    ? normalized as CloudflareCacheStatus
    : null;
}

function parseRay(value: string | null): Readonly<{
  colo: string;
  ray: string;
}> | null {
  const ray = value?.trim();
  if (!ray) return null;
  const match = /^([0-9a-f]+)-([a-z]{3})$/iu.exec(ray);
  const colo = match?.[2];
  return colo
    ? Object.freeze({ colo: colo.toUpperCase(), ray })
    : null;
}

async function probePublicWorkshop(
  url: URL,
  fetchImplementation: typeof fetch,
): Promise<LocatedWorkshopConsumerCacheProbe> {
  const isRsc = url.searchParams.has('_rsc');
  const expectedContentType = isRsc ? 'text/x-component' : 'text/html';
  let response: Response;
  try {
    response = await fetchImplementation(url, {
      method: 'GET',
      headers: {
        Accept: expectedContentType,
        ...(isRsc ? { RSC: '1' } : {}),
        'Accept-Language': 'en',
        'User-Agent': 'Daoyuan-Workshop-Revalidation-Smoke',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw smokeFailure('public probe request failed', error);
  }

  if (response.status !== 200 || response.redirected) {
    return rejectProbe(response, `expected a direct 200, received ${response.status}`);
  }
  if (response.headers.get('x-daoyuan-zone') !== 'workshop') {
    return rejectProbe(response, 'the Workshop delivery unit did not respond');
  }
  const contentType = response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
  if (contentType !== expectedContentType) {
    return rejectProbe(response, `expected ${expectedContentType}`);
  }
  const cacheStatus = parseCacheStatus(
    response.headers.get('x-vinext-cache') ?? response.headers.get('cf-cache-status'),
  );
  if (!cacheStatus) {
    return rejectProbe(response, 'cache status is missing or unsupported');
  }
  if (uncacheableStatuses.has(cacheStatus)) {
    return rejectProbe(response, `the route is not cacheable (${cacheStatus})`);
  }
  const ray = parseRay(response.headers.get('cf-ray'));
  if (!ray) {
    return rejectProbe(response, 'CF-Ray is missing or invalid');
  }
  try {
    await response.arrayBuffer();
  } catch (error) {
    throw smokeFailure('could not read the public probe response', error);
  }
  return Object.freeze({
    cacheStatus,
    colo: ray.colo,
    ray: ray.ray,
  });
}

async function defaultWait(milliseconds: number): Promise<void> {
  await delay(milliseconds);
}

async function establishCacheHit(
  url: URL,
  fetchImplementation: typeof fetch,
  wait: (milliseconds: number) => Promise<void>,
): Promise<LocatedWorkshopConsumerCacheProbe> {
  for (let attempt = 0; attempt < MAX_WARM_PROBES; attempt += 1) {
    if (attempt > 0) await wait(PROBE_INTERVAL_MS);
    const probe = await probePublicWorkshop(url, fetchImplementation);
    if (probe.cacheStatus === 'HIT') return probe;
  }
  throw smokeFailure('could not establish a cache HIT before Queue publication');
}

function publicProbe(
  probe: LocatedWorkshopConsumerCacheProbe,
): WorkshopConsumerCacheProbe {
  return Object.freeze({
    cacheStatus: probe.cacheStatus,
    ray: probe.ray,
  });
}

/**
 * Proves the deployed Queue -> Registry consumer -> cache-tag purge path by
 * observing one public HTML or full-navigation RSC cache generation move from
 * HIT to cold and back to HIT.
 * Queue acceptance alone is deliberately insufficient.
 */
export async function runWorkshopConsumerRevalidationSmoke(
  input: WorkshopConsumerRevalidationSmokeInput,
): Promise<WorkshopConsumerRevalidationSmokeResult> {
  const url = publicWorkshopUrl(input.publicSiteOrigin, input.representation ?? 'html');
  const fetchImplementation = input.fetchImplementation ?? fetch;
  const wait = input.wait ?? defaultWait;
  const baseline = await establishCacheHit(url, fetchImplementation, wait);

  try {
    await input.publish();
  } catch (error) {
    throw smokeFailure('could not publish the Queue trigger', error);
  }

  let invalidation: LocatedWorkshopConsumerCacheProbe | null = null;
  for (let attempt = 0; attempt < MAX_REVALIDATION_PROBES; attempt += 1) {
    if (attempt > 0) await wait(PROBE_INTERVAL_MS);
    const probe = await probePublicWorkshop(url, fetchImplementation);
    if (probe.colo !== baseline.colo) continue;

    if (!invalidation) {
      if (invalidationStatuses.has(probe.cacheStatus)) invalidation = probe;
      continue;
    }
    if (probe.cacheStatus !== 'HIT') continue;

    return Object.freeze({
      url: url.href,
      colo: baseline.colo,
      baseline: publicProbe(baseline),
      invalidation: publicProbe(invalidation),
      refill: publicProbe(probe),
    });
  }

  throw invalidation
    ? smokeFailure('did not observe a refilled cache HIT')
    : smokeFailure('did not observe cache invalidation');
}

function parseTarget(arguments_: readonly unknown[]): WorkshopDeploymentTarget {
  if (arguments_.length !== 1) {
    throw smokeFailure('requires exactly one target: preview or production');
  }
  const target = workshopDeploymentTargetSchema.safeParse(arguments_[0]);
  if (!target.success) {
    throw smokeFailure('requires exactly one target: preview or production');
  }
  return target.data;
}

function formatResult(
  target: WorkshopDeploymentTarget,
  result: WorkshopConsumerRevalidationSmokeResult,
): readonly string[] {
  return Object.freeze([
    'Workshop consumer revalidation smoke passed.',
    `Environment: ${target}`,
    `URL: ${result.url}`,
    `Cloudflare colo: ${result.colo}`,
    `Cache transition: ${result.baseline.cacheStatus} -> ${result.invalidation.cacheStatus} -> ${result.refill.cacheStatus}`,
    `CF-Ray evidence: ${result.baseline.ray}, ${result.invalidation.ray}, ${result.refill.ray}`,
    'Queue trigger: card_manifest_reconciliation',
  ]);
}

const projectRoot = resolve(import.meta.dirname, '../..');

async function main(): Promise<void> {
  const target = parseTarget(process.argv.slice(2));
  const deploymentInput = await readCloudflareDeploymentInput(
    projectRoot,
    target,
    process.env,
  );
  const hook = await prepareWorkshopRegistryDeploymentHook({
    accountId: deploymentInput.accountId,
    apiToken: deploymentInput.apiToken,
    target,
  });
  for (const representation of ['html', 'rsc'] as const) {
    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: deploymentInput.runtimeVariables.PUBLIC_SITE_ORIGIN ?? '',
      representation,
      publish: hook.publish,
    });
    console.log(`Representation: ${representation.toUpperCase()}`);
    for (const line of formatResult(target, result)) console.log(line);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop consumer revalidation smoke failed',
    );
    process.exitCode = 1;
  });
}

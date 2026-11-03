import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import type { RegistryMetadataQueueMessageDataV1 } from '@daoyuan/registry/domain';
import { z } from 'zod';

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
const representations = ['html', 'rsc'] as const;
type WorkshopRepresentation = typeof representations[number];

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

type WorkshopRepresentationRevalidationResult = Readonly<{
  url: string;
  colo: string;
  baseline: WorkshopConsumerCacheProbe;
  invalidation: WorkshopConsumerCacheProbe;
  refill: WorkshopConsumerCacheProbe;
}>;

type WorkshopControlRetentionResult = Readonly<{
  url: string;
  colo: string;
  baseline: WorkshopConsumerCacheProbe;
  retained: WorkshopConsumerCacheProbe;
}>;

export type WorkshopConsumerRevalidationSmokeResult = Readonly<Record<
  WorkshopRepresentation,
  WorkshopRepresentationRevalidationResult
> & {
  control?: Readonly<Record<WorkshopRepresentation, WorkshopControlRetentionResult>>;
}>;

export type WorkshopConsumerRevalidationSmokeInput = Readonly<{
  publicSiteOrigin: string;
  publish: () => Promise<void>;
  /** Public page the trigger must invalidate; defaults to the directory. */
  pathname?: string;
  /** Public page the trigger must leave cached, proving the refresh was scoped. */
  controlPathname?: string;
  fetchImplementation?: typeof fetch;
  wait?: (milliseconds: number) => Promise<void>;
}>;

type LocatedWorkshopConsumerCacheProbe = WorkshopConsumerCacheProbe & Readonly<{
  colo: string;
}>;

type WorkshopProbeTarget = Readonly<{ label: string; url: URL }>;

function smokeFailure(reason: string, cause?: unknown): Error {
  return new Error(
    `Workshop consumer revalidation smoke ${reason}`,
    cause === undefined ? undefined : { cause },
  );
}

function publicWorkshopUrl(
  publicSiteOrigin: string,
  pathname: string,
  representation: WorkshopRepresentation,
): URL {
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
  const url = new URL(pathname, origin);
  if (
    url.origin !== origin.origin
    || url.pathname !== pathname
    || (pathname !== PUBLIC_WORKSHOP_PATH && !pathname.startsWith(`${PUBLIC_WORKSHOP_PATH}/`))
  ) {
    throw smokeFailure(`has an invalid public Workshop page path: ${pathname}`);
  }
  if (representation === 'rsc') url.search = '?_rsc';
  return url;
}

function probeTargets(
  publicSiteOrigin: string,
  pathname: string,
  labelPrefix: string,
): Readonly<Record<WorkshopRepresentation, WorkshopProbeTarget>> {
  return Object.freeze({
    html: { label: `${labelPrefix}HTML`, url: publicWorkshopUrl(publicSiteOrigin, pathname, 'html') },
    rsc: { label: `${labelPrefix}RSC`, url: publicWorkshopUrl(publicSiteOrigin, pathname, 'rsc') },
  });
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
  const cacheStatus = parseCacheStatus(response.headers.get('x-vinext-cache'));
  if (!cacheStatus) {
    return rejectProbe(response, 'X-Vinext-Cache is missing or unsupported');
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

async function establishCacheHits(
  targets: readonly WorkshopProbeTarget[],
  fetchImplementation: typeof fetch,
  wait: (milliseconds: number) => Promise<void>,
): Promise<ReadonlyMap<WorkshopProbeTarget, LocatedWorkshopConsumerCacheProbe>> {
  // Each target keeps its own baseline colo; later probes compare to it.
  const baselines = new Map<WorkshopProbeTarget, LocatedWorkshopConsumerCacheProbe>();
  for (let attempt = 0; attempt < MAX_WARM_PROBES; attempt += 1) {
    if (attempt > 0) await wait(PROBE_INTERVAL_MS);
    await Promise.all(targets.filter(target => !baselines.has(target)).map(async (target) => {
      const probe = await probePublicWorkshop(target.url, fetchImplementation);
      if (probe.cacheStatus === 'HIT') baselines.set(target, probe);
    }));
    if (baselines.size === targets.length) return baselines;
  }
  throw smokeFailure(targets.filter(target => !baselines.has(target)).map(target => (
    `${target.label} could not establish a cache HIT before Queue publication`
  )).join('; '));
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
 * warming public HTML and full-navigation RSC, then observing both cache
 * generations move from HIT to cold and back to HIT in their baseline colos
 * after one publication. An optional control page must stay cached after that
 * invalidation, proving the refresh was scoped rather than a full purge.
 * Queue acceptance alone is deliberately insufficient.
 */
export async function runWorkshopConsumerRevalidationSmoke(
  input: WorkshopConsumerRevalidationSmokeInput,
): Promise<WorkshopConsumerRevalidationSmokeResult> {
  const pathname = input.pathname ?? PUBLIC_WORKSHOP_PATH;
  const watched = probeTargets(input.publicSiteOrigin, pathname, '');
  const control = input.controlPathname === undefined
    ? null
    : probeTargets(input.publicSiteOrigin, input.controlPathname, 'Control ');
  if (control && input.controlPathname === pathname) {
    throw smokeFailure('requires a control page different from the invalidated page');
  }
  const fetchImplementation = input.fetchImplementation ?? fetch;
  const wait = input.wait ?? defaultWait;
  const baselines = await establishCacheHits(
    [...Object.values(watched), ...(control ? Object.values(control) : [])],
    fetchImplementation,
    wait,
  );
  const baseline = (target: WorkshopProbeTarget) => baselines.get(target)!;

  try {
    await input.publish();
  } catch (error) {
    throw smokeFailure('could not publish the Queue trigger', error);
  }

  const invalidations: Partial<Record<WorkshopRepresentation, LocatedWorkshopConsumerCacheProbe>> = {};
  const results: Partial<Record<WorkshopRepresentation, WorkshopRepresentationRevalidationResult>> = {};
  const retained: Partial<Record<WorkshopRepresentation, LocatedWorkshopConsumerCacheProbe>> = {};
  // Control HITs count only after a probe round that began once the purge was observed.
  let purgeObserved = false;
  for (let attempt = 0; attempt < MAX_REVALIDATION_PROBES; attempt += 1) {
    if (attempt > 0) await wait(PROBE_INTERVAL_MS);
    const roundAfterPurge = purgeObserved;
    await Promise.all([
      ...representations.filter(representation => !results[representation]).map(
        async (representation) => {
          const target = watched[representation];
          const probe = await probePublicWorkshop(target.url, fetchImplementation);
          if (probe.colo !== baseline(target).colo) return;

          const invalidation = invalidations[representation];
          if (!invalidation) {
            if (invalidationStatuses.has(probe.cacheStatus)) invalidations[representation] = probe;
            return;
          }
          if (probe.cacheStatus !== 'HIT') return;

          results[representation] = Object.freeze({
            url: target.url.href,
            colo: baseline(target).colo,
            baseline: publicProbe(baseline(target)),
            invalidation: publicProbe(invalidation),
            refill: publicProbe(probe),
          });
        },
      ),
      ...(control ? representations.map(async (representation) => {
        const target = control[representation];
        const probe = await probePublicWorkshop(target.url, fetchImplementation);
        if (probe.colo !== baseline(target).colo) return;
        if (invalidationStatuses.has(probe.cacheStatus)) {
          throw smokeFailure(`${target.label} was invalidated; the refresh was not scoped`);
        }
        if (roundAfterPurge && probe.cacheStatus === 'HIT') retained[representation] = probe;
      }) : []),
    ]);
    purgeObserved ||= Object.keys(invalidations).length > 0;
    if (!results.html || !results.rsc) continue;
    if (!control) return Object.freeze({ html: results.html, rsc: results.rsc });
    if (retained.html && retained.rsc) {
      const controlResult = (representation: WorkshopRepresentation) => Object.freeze({
        url: control[representation].url.href,
        colo: baseline(control[representation]).colo,
        baseline: publicProbe(baseline(control[representation])),
        retained: publicProbe(retained[representation]!),
      });
      return Object.freeze({
        html: results.html,
        rsc: results.rsc,
        control: Object.freeze({ html: controlResult('html'), rsc: controlResult('rsc') }),
      });
    }
  }

  const unfinished = representations.filter(representation => !results[representation]);
  if (unfinished.length === 0 && control) {
    throw smokeFailure(representations.filter(representation => !retained[representation]).map(representation => (
      `${control[representation].label} had no same-colo cache HIT after the invalidation`
    )).join('; '));
  }
  throw smokeFailure(unfinished.map(representation => (
    `${representation.toUpperCase()} ${invalidations[representation]
      ? 'did not observe a refilled cache HIT'
      : 'did not observe cache invalidation'}`
  )).join('; '));
}

const USAGE = 'requires a target (preview or production), optionally with '
  + '--request <committed Registry request ID> --page <invalidated page> --control <retained page>';

export type WorkshopRevalidationSmokeCommand = Readonly<{
  target: WorkshopDeploymentTarget;
  message: RegistryMetadataQueueMessageDataV1;
  pathname?: string;
  controlPathname?: string;
}>;

function parseSmokeArguments(arguments_: readonly string[]) {
  try {
    return parseArgs({
      args: [...arguments_],
      allowPositionals: true,
      strict: true,
      options: {
        request: { type: 'string' },
        page: { type: 'string' },
        control: { type: 'string' },
      },
    });
  } catch (error) {
    throw smokeFailure(USAGE, error);
  }
}

/**
 * Without options, one forced reconciliation proves the full refresh path. A
 * scoped run wakes the consumer for one already committed Registry request; it
 * drains an empty FIFO and refreshes only that request's dependencies.
 */
export function workshopRevalidationSmokeCommand(
  options: Readonly<{ target: unknown; request?: string; page?: string; control?: string }>,
): WorkshopRevalidationSmokeCommand {
  const target = workshopDeploymentTargetSchema.safeParse(options.target);
  if (!target.success) throw smokeFailure(USAGE);
  const { request, page, control } = options;
  if (request === undefined && page === undefined && control === undefined) {
    return Object.freeze<WorkshopRevalidationSmokeCommand>({
      target: target.data,
      message: { kind: 'card_manifest_reconciliation' },
    });
  }
  const requestId = z.uuidv7().safeParse(request);
  if (!requestId.success || page === undefined || control === undefined) {
    throw smokeFailure(USAGE);
  }
  return Object.freeze<WorkshopRevalidationSmokeCommand>({
    target: target.data,
    message: { kind: 'request_committed', requestId: requestId.data },
    pathname: page,
    controlPathname: control,
  });
}

export function parseWorkshopRevalidationSmokeCommand(
  arguments_: readonly string[],
): WorkshopRevalidationSmokeCommand {
  const parsed = parseSmokeArguments(arguments_);
  if (parsed.positionals.length !== 1) throw smokeFailure(USAGE);
  return workshopRevalidationSmokeCommand({ target: parsed.positionals[0], ...parsed.values });
}

/**
 * Resolves the target's public origin and Queue trigger from the Cloudflare
 * deployment input, before any probe or publication.
 */
export async function prepareWorkshopRevalidationSmoke(
  command: WorkshopRevalidationSmokeCommand,
  workshopRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<WorkshopConsumerRevalidationSmokeInput> {
  const deploymentInput = await readCloudflareDeploymentInput(workshopRoot, command.target, environment);
  const hook = await prepareWorkshopRegistryDeploymentHook({
    accountId: deploymentInput.accountId,
    apiToken: deploymentInput.apiToken,
    target: command.target,
    message: command.message,
  });
  return {
    publicSiteOrigin: deploymentInput.runtimeVariables.PUBLIC_SITE_ORIGIN ?? '',
    publish: hook.publish,
    pathname: command.pathname,
    controlPathname: command.controlPathname,
  };
}

function formatResult(
  target: WorkshopDeploymentTarget,
  result: WorkshopRepresentationRevalidationResult,
): readonly string[] {
  return Object.freeze([
    'Workshop consumer revalidation smoke passed.',
    `Environment: ${target}`,
    `URL: ${result.url}`,
    `Cloudflare colo: ${result.colo}`,
    `Cache transition: ${result.baseline.cacheStatus} -> ${result.invalidation.cacheStatus} -> ${result.refill.cacheStatus}`,
    `CF-Ray evidence: ${result.baseline.ray}, ${result.invalidation.ray}, ${result.refill.ray}`,
  ]);
}

function formatControl(result: WorkshopControlRetentionResult): readonly string[] {
  return Object.freeze([
    `Control URL: ${result.url}`,
    `Control colo: ${result.colo}`,
    `Control cache: ${result.baseline.cacheStatus} -> ${result.retained.cacheStatus} (retained)`,
    `Control CF-Ray evidence: ${result.baseline.ray}, ${result.retained.ray}`,
  ]);
}

const projectRoot = resolve(import.meta.dirname, '../..');

async function main(): Promise<void> {
  const command = parseWorkshopRevalidationSmokeCommand(process.argv.slice(2));
  const results = await runWorkshopConsumerRevalidationSmoke(
    await prepareWorkshopRevalidationSmoke(command, projectRoot, process.env),
  );
  for (const representation of representations) {
    console.log(`Representation: ${representation.toUpperCase()}`);
    for (const line of formatResult(command.target, results[representation])) console.log(line);
    if (results.control) {
      for (const line of formatControl(results.control[representation])) console.log(line);
    }
  }
  console.log(`Queue trigger: ${command.message.kind} (shared by HTML and RSC)`);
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

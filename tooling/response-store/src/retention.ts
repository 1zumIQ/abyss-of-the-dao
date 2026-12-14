/**
 * Retirement of Workers Response Store data for Worker versions that can no
 * longer serve traffic. The store scopes every R2 object under
 * `runtime-cache/<version-id>/`; this module inventories those prefixes,
 * classifies them against the Worker's deployments and versions, and deletes
 * only whole prefixes that are still retired when the deletion runs.
 */
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

const CACHE_ROOT = 'runtime-cache/';
// Upstream retains abandoned write reservations for one hour before its alarm
// fences them, so a version keeps its data for that long after leaving traffic.
export const DEFAULT_SETTLE_MS = 60 * 60 * 1000;
export const ROLLBACK_DEPTH = { production: 3, preview: 1 } as const;
const DELETE_BATCH_SIZE = 1000;

const versionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export function isVersionId(value: string): boolean {
  return versionIdPattern.test(value);
}

export type Deployment = Readonly<{ createdOn: string; versionIds: readonly string[] }>;
export type WorkerVersion = Readonly<{ id: string; createdOn: string }>;

export type DeploymentSource = Readonly<{
  /** Most recent deployments, in any order. The newest one is current. */
  deployments(): Promise<readonly Deployment[]>;
  /** Every version of the Worker. */
  versions(): Promise<readonly WorkerVersion[]>;
}>;

type ListedObject = Readonly<{ key: string; size: number }>;
type ListPage = Readonly<{
  objects: readonly ListedObject[];
  /** Delimited prefixes, present only when listing with a delimiter. */
  prefixes: readonly string[];
  cursor?: string;
}>;

export type CacheBucket = Readonly<{
  list(options: Readonly<{ prefix: string; delimiter?: '/'; cursor?: string }>): Promise<ListPage>;
  delete(keys: readonly string[]): Promise<void>;
}>;

export type RetentionPolicy = Readonly<{
  /** Previous deployments whose versions remain rollback targets. */
  rollbackDepth: number;
  /** Additional versions the operator keeps as rollback targets. */
  retain: readonly string[];
  settleMs: number;
}>;

type PrefixClass = 'active' | 'rollback-protected' | 'retired' | 'unknown';

export type PrefixClassification = Readonly<{
  prefix: string;
  versionId: string | null;
  class: PrefixClass;
  reason: string;
}>;

function newestFirst(deployments: readonly Deployment[]): Deployment[] {
  return [...deployments].sort((left, right) => (
    Date.parse(right.createdOn) - Date.parse(left.createdOn)
  ));
}

/**
 * Classify version prefixes. Age never retires a prefix: a version is retired
 * only when it is a known version of this Worker outside the current
 * deployment, the rollback set and the settling window.
 */
export function classifyPrefixes({
  prefixes,
  deployments,
  versions,
  policy,
  now,
}: Readonly<{
  prefixes: readonly string[];
  deployments: readonly Deployment[];
  versions: readonly WorkerVersion[];
  policy: RetentionPolicy;
  now: number;
}>): PrefixClassification[] {
  const history = newestFirst(deployments);
  const current = history[0];
  if (!current) throw new Error('The Worker has no deployment; the active version is unknown.');
  const active = new Set(current.versionIds);
  const retained = new Set(policy.retain);
  const rollback = new Set(history.slice(1, policy.rollbackDepth + 1).flatMap(
    (deployment) => deployment.versionIds,
  ));
  const known = new Map(versions.map((version) => [version.id, version]));
  const currentAt = Date.parse(current.createdOn);
  const oldestAt = Date.parse(history.at(-1)!.createdOn);

  // When the version stopped serving: the deployment that replaced it, or, for
  // a version absent from the listed history, no earlier than its creation or
  // the oldest listed deployment.
  function quietSince(version: WorkerVersion): number {
    const index = history.findIndex((deployment) => deployment.versionIds.includes(version.id));
    if (index > 0) return Date.parse(history[index - 1]!.createdOn);
    return Math.max(Date.parse(version.createdOn), oldestAt);
  }

  function classify(id: string): Omit<PrefixClassification, 'prefix' | 'versionId'> {
    if (!isVersionId(id)) return { class: 'unknown', reason: 'not a Worker version ID' };
    if (active.has(id)) return { class: 'active', reason: 'in the current deployment' };
    if (retained.has(id)) return { class: 'rollback-protected', reason: 'explicitly retained' };
    if (rollback.has(id)) {
      return {
        class: 'rollback-protected',
        reason: `in one of the previous ${policy.rollbackDepth} deployments`,
      };
    }
    const version = known.get(id);
    if (!version) return { class: 'unknown', reason: 'not a version of this Worker' };
    if (Date.parse(version.createdOn) > currentAt) {
      return { class: 'rollback-protected', reason: 'uploaded after the current deployment' };
    }
    if (now - quietSince(version) < policy.settleMs) {
      return { class: 'rollback-protected', reason: 'left traffic within the settling window' };
    }
    return { class: 'retired', reason: 'not deployed, retained or settling' };
  }

  return prefixes.map((prefix) => {
    const id = prefix.slice(CACHE_ROOT.length, -1);
    return { prefix, versionId: isVersionId(id) ? id : null, ...classify(id) };
  });
}

/** Object layout below the version: `r2-v2` or `r2-v2/shards-<count>`. */
function objectLayout(prefix: string, key: string): string {
  const [layout = '', shards] = key.slice(prefix.length).split('/');
  return shards?.startsWith('shards-') ? `${layout}/${shards}` : layout;
}

/**
 * CacheMetadata Durable Object names of a version, derived from its R2 layouts.
 * Upstream documents names only for the current `r2-v2` layout.
 */
function metadataObjectNames(versionId: string, layouts: readonly string[]): string[] {
  return layouts.flatMap((layout) => {
    if (layout === 'r2-v2') return [`${versionId}:r2-v2`];
    const shards = /^r2-v2\/shards-(\d+)$/u.exec(layout);
    if (!shards) return [];
    const count = Number(shards[1]);
    return Array.from(
      { length: count },
      (_, index) => `${versionId}:r2-v2:metadata-shard:${index}-of-${count}`,
    );
  });
}

type PrefixInventory = PrefixClassification & Readonly<{
  objects: number;
  bytes: number;
  /** False when the bounded listing stopped before the end of the prefix. */
  complete: boolean;
  layouts: readonly string[];
}>;

export type Inventory = Readonly<{
  currentDeployment: Deployment;
  prefixes: readonly PrefixInventory[];
  /** Objects directly under `runtime-cache/`, outside any version prefix. */
  looseObjects: readonly string[];
}>;

const listRoot = Effect.fn('response-store.list-root')(function* (bucket: CacheBucket) {
  const prefixes = new Set<string>();
  const objects: string[] = [];
  let cursor: string | undefined;
  do {
    const page = yield* portStep(() => bucket.list({ prefix: CACHE_ROOT, delimiter: '/', cursor }));
    for (const prefix of page.prefixes) if (prefix.startsWith(CACHE_ROOT)) prefixes.add(prefix);
    objects.push(...page.objects.map(({ key }) => key));
    cursor = page.cursor;
  } while (cursor);
  return { prefixes: [...prefixes].sort(), objects };
});

/**
 * Hands each page under `prefix` to `onPage`, for at most `maxPages` pages.
 * Succeeds with false when that bound stopped the listing before its end.
 */
const listPrefix = Effect.fn('response-store.list-prefix')(function* (
  bucket: CacheBucket,
  prefix: string,
  onPage: (objects: ListedObject[]) => void,
  maxPages: number = Number.POSITIVE_INFINITY,
) {
  let cursor: string | undefined;
  let pages = 0;
  do {
    if (pages === maxPages) return false;
    const page = yield* portStep(() => bucket.list({ prefix, cursor }));
    pages += 1;
    // Never act on a key outside the requested prefix, whatever the API returns.
    onPage(page.objects.filter(({ key }) => key.startsWith(prefix)));
    cursor = page.cursor;
  } while (cursor);
  return true;
});

const measurePrefix = Effect.fn('response-store.measure-prefix')(function* (bucket: CacheBucket, prefix: string, maxPages: number) {
  let objects = 0;
  let bytes = 0;
  const layouts = new Set<string>();
  const complete = yield* listPrefix(bucket, prefix, (page) => {
    for (const object of page) {
      objects += 1;
      bytes += object.size;
      layouts.add(objectLayout(prefix, object.key));
    }
  }, maxPages);
  return { objects, bytes, complete, layouts: [...layouts].sort() };
});

/** The deployment history and versions of the Worker, read together. */
const readDeploymentSource = (source: DeploymentSource) => Effect.all([
  portStep(() => source.deployments()),
  portStep(() => source.versions()),
], { concurrency: 'unbounded' });

/** `classifyPrefixes`, with its refusal of a Worker without deployments as a failure. */
const classify = (input: Parameters<typeof classifyPrefixes>[0]) => Effect.try({
  try: () => classifyPrefixes(input),
  catch: (error) => error,
});

export const takeInventory = Effect.fn('response-store.take-inventory')(function* ({
  bucket,
  source,
  policy,
  now,
  maxPagesPerPrefix,
}: Readonly<{
  bucket: CacheBucket;
  source: DeploymentSource;
  policy: RetentionPolicy;
  now: number;
  maxPagesPerPrefix: number;
}>): Effect.fn.Return<Inventory, unknown> {
  const [[deployments, versions], root] = yield* Effect.all([
    readDeploymentSource(source),
    listRoot(bucket),
  ], { concurrency: 'unbounded' });
  const classified = yield* classify({
    prefixes: root.prefixes, deployments, versions, policy, now,
  });
  const prefixes: PrefixInventory[] = [];
  for (const classification of classified) {
    prefixes.push({
      ...classification,
      ...yield* measurePrefix(bucket, classification.prefix, maxPagesPerPrefix),
    });
  }
  return {
    currentDeployment: newestFirst(deployments)[0]!,
    prefixes,
    looseObjects: root.objects,
  };
});

export type RetirementTarget = Readonly<{ versionId: string; layouts: readonly string[] }>;

type VersionReceipt = Readonly<{
  versionId: string;
  outcome: 'removed' | 'already-absent' | 'incomplete';
  objectsDeleted: number;
  bytesDeleted: number;
  /** Objects still listed under the prefix after deletion; null when unread. */
  remainingObjects: number | null;
  failures: readonly Readonly<{ key: string; message: string }>[];
  /** Why the run stopped while processing this version. */
  error?: string;
}>;

export type RetirementReceipt = Readonly<{
  versions: readonly VersionReceipt[];
  metadataStorage: Readonly<{
    outcome: 'deferred';
    reason: string;
    durableObjectNames: readonly string[];
  }>;
}>;

export class RetirementFenceError extends Error {
  constructor(readonly blocked: readonly PrefixClassification[], options?: ErrorOptions) {
    super(`Refusing to delete prefixes that are no longer retired: ${
      blocked.map(({ prefix, class: kind, reason }) => `${prefix} (${kind}: ${reason})`).join(', ')
    }`, options);
    this.name = 'RetirementFenceError';
  }
}

/**
 * A listing failed after deletions may have started. `receipt` keeps every
 * version processed so far, including the interrupted one, because deleted
 * objects cannot be recounted by a later run.
 */
export class RetirementInterruptedError extends Error {
  constructor(readonly receipt: RetirementReceipt, options?: ErrorOptions) {
    super('Response Store retirement stopped before it finished.', options);
    this.name = 'RetirementInterruptedError';
  }
}

const deleteAll = Effect.fn('response-store.delete-all')(function* (
  bucket: CacheBucket,
  objects: readonly ListedObject[],
) {
  const deleted: ListedObject[] = [];
  const failures: { key: string; message: string }[] = [];
  for (let offset = 0; offset < objects.length; offset += DELETE_BATCH_SIZE) {
    const batch = objects.slice(offset, offset + DELETE_BATCH_SIZE);
    yield* portStep(() => bucket.delete(batch.map(({ key }) => key))).pipe(
      Effect.match({
        onSuccess: () => {
          deleted.push(...batch);
        },
        onFailure: (error) => {
          const message = error instanceof Error ? error.message : String(error);
          failures.push(...batch.map(({ key }) => ({ key, message })));
        },
      }),
    );
  }
  return { deleted, failures };
});

const collect = Effect.fn('response-store.collect')(function* (bucket: CacheBucket, prefix: string) {
  const objects: ListedObject[] = [];
  yield* listPrefix(bucket, prefix, (page) => {
    objects.push(...page);
  });
  return objects;
});

/**
 * Classify each planned version against fresh deployment data. Apply refuses
 * the whole run when any of them is no longer retired.
 */
export const classifyRetirementTargets = Effect.fn('response-store.classify-retirement-targets')(function* ({
  source,
  policy,
  targets,
  now,
}: Readonly<{
  source: DeploymentSource;
  policy: RetentionPolicy;
  targets: readonly RetirementTarget[];
  now: number;
}>): Effect.fn.Return<PrefixClassification[], unknown> {
  const [deployments, versions] = yield* readDeploymentSource(source);
  return yield* classify({
    prefixes: targets.map(({ versionId }) => `${CACHE_ROOT}${versionId}/`),
    deployments,
    versions,
    policy,
    now,
  });
});

/**
 * Delete the whole R2 prefix of each planned version after re-checking, with
 * fresh deployment data, that every one is still retired. Any other class
 * aborts the run before the first deletion. Repeating a completed run finds
 * no objects and reports `already-absent`.
 */
export const retireVersions = Effect.fn('response-store.retire-versions')(function* ({
  bucket,
  source,
  policy,
  targets,
  now,
}: Readonly<{
  bucket: CacheBucket;
  source: DeploymentSource;
  policy: RetentionPolicy;
  targets: readonly RetirementTarget[];
  now: number;
}>): Effect.fn.Return<RetirementReceipt, unknown> {
  const current = yield* classifyRetirementTargets({ source, policy, targets, now });
  const blocked = current.filter((classification) => classification.class !== 'retired');
  if (blocked.length > 0) return yield* Effect.fail(new RetirementFenceError(blocked));

  const metadataStorage = {
    outcome: 'deferred',
    reason: 'No application-owned path calls deleteAll() on retired CacheMetadata objects.',
    durableObjectNames: targets.flatMap(({ versionId, layouts }) => (
      metadataObjectNames(versionId, layouts)
    )),
  } as const;
  const receipts: VersionReceipt[] = [];
  for (const { prefix, versionId } of current) {
    let deleted: ListedObject[] = [];
    let failures: { key: string; message: string }[] = [];
    yield* Effect.gen(function* () {
      const objects = yield* collect(bucket, prefix);
      ({ deleted, failures } = yield* deleteAll(bucket, objects));
      const remaining = yield* collect(bucket, prefix);
      const remainingKeys = new Set(remaining.map(({ key }) => key));
      // Bulk API errors do not identify failed keys; readback accounts for
      // the successful deletions in a partially completed batch.
      const failedKeys = new Set(failures.map(({ key }) => key));
      deleted.push(...objects.filter(({ key }) => failedKeys.has(key) && !remainingKeys.has(key)));
      failures = failures.filter(({ key }) => remainingKeys.has(key));
      const remainingObjects = remaining.length;
      receipts.push({
        versionId: versionId!,
        outcome: remainingObjects > 0 || failures.length > 0
          ? 'incomplete'
          : deleted.length > 0 ? 'removed' : 'already-absent',
        objectsDeleted: deleted.length,
        bytesDeleted: deleted.reduce((total, { size }) => total + size, 0),
        remainingObjects,
        failures,
      });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => {
        receipts.push({
          versionId: versionId!,
          outcome: 'incomplete',
          objectsDeleted: deleted.length,
          bytesDeleted: deleted.reduce((total, { size }) => total + size, 0),
          remainingObjects: null,
          failures,
          error: error instanceof Error ? error.message : String(error),
        });
        return Effect.fail(new RetirementInterruptedError({ versions: receipts, metadataStorage }, { cause: error }));
      }),
    );
  }
  return { versions: receipts, metadataStorage };
});

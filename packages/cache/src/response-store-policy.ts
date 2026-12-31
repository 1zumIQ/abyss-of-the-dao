import * as z from 'zod';

// Shared by the operator CLI and the scheduled Response Store Workflow.
export const CACHE_ROOT = 'runtime-cache/';
// Upstream retains abandoned write reservations for one hour before its alarm
// fences them, so a version keeps its data for that long after leaving traffic.
export const DEFAULT_SETTLE_MS = 60 * 60 * 1000;
export const ROLLBACK_DEPTH = { production: 3, preview: 1 } as const;

const versionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export function isVersionId(value: string): boolean {
  return versionIdPattern.test(value);
}

export function cacheVersionPrefix(id: string): string {
  return `${CACHE_ROOT}${id}/`;
}

export const workerVersionIdSchema = z.string().regex(versionIdPattern, 'Expected a Worker version ID');

export type Deployment = Readonly<{ createdOn: string; versionIds: readonly string[] }>;
export type WorkerVersion = Readonly<{ id: string; createdOn: string }>;

export const retentionPolicySchema = z.strictObject({
  /** Previous deployments whose versions remain rollback targets. */
  rollbackDepth: z.number().int().nonnegative(),
  /** Additional versions the operator keeps as rollback targets. */
  retain: z.array(workerVersionIdSchema).readonly(),
  settleMs: z.number().int().nonnegative(),
});
export type RetentionPolicy = Readonly<z.output<typeof retentionPolicySchema>>;

type PrefixClass = 'active' | 'rollback-protected' | 'retired' | 'unknown';

export type PrefixClassification = Readonly<{
  prefix: string;
  versionId: string | null;
  class: PrefixClass;
  reason: string;
}>;

export function newestFirst(deployments: readonly Deployment[]): Deployment[] {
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

  function classify(id: string | null): Omit<PrefixClassification, 'prefix' | 'versionId'> {
    if (id === null) return { class: 'unknown', reason: 'not a Worker version ID' };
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
    const versionId = isVersionId(id) && prefix === cacheVersionPrefix(id) ? id : null;
    return { prefix, versionId, ...classify(versionId) };
  });
}

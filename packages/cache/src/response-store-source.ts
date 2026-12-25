import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import * as z from 'zod';

import type { Deployment, WorkerVersion } from '@daoyuan/cache/response-store-policy';

const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)));
const deploymentsSchema = z.object({
  deployments: z.array(z.object({
    created_on: timestamp,
    versions: z.array(z.object({ version_id: z.string().min(1) })).min(1),
  })).min(1),
});
const versionsSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    metadata: z.object({ created_on: timestamp }),
  })),
});
const pageInfo = z.object({ total_count: z.number().int().nonnegative() });

export type DeploymentSource = Readonly<{
  deployments(): Promise<readonly Deployment[]>;
  versions(): Promise<readonly WorkerVersion[]>;
}>;

/** The operator CLI and the Workflow read identical deployment history and version pages. */
export function deploymentSource(
  worker: string,
  read: (path: string) => Promise<{ result?: unknown; result_info?: unknown }>,
): DeploymentSource {
  const script = '/workers/scripts/' + encodeURIComponent(worker);
  return {
    deployments: promiseFunction(Effect.fn('cache.deployments')(function* () {
      const { result } = yield* portStep(() => read(script + '/deployments'));
      return deploymentsSchema.parse(result).deployments.map(deployment => ({
        createdOn: deployment.created_on,
        versionIds: deployment.versions.map(({ version_id }) => version_id),
      }));
    })),
    versions: promiseFunction(Effect.fn('cache.versions')(function* () {
      const versions: WorkerVersion[] = [];
      for (let page = 1; ; page++) {
        const { result, result_info } = yield* portStep(() => read(script + '/versions?page=' + page + '&per_page=100'));
        const { items } = versionsSchema.parse(result);
        versions.push(...items.map(({ id, metadata }) => ({ id, createdOn: metadata.created_on })));
        const { total_count } = pageInfo.parse(result_info);
        if (versions.length >= total_count) return versions;
        if (!items.length) throw new Error('Incomplete Worker version list');
      }
    })),
  };
}

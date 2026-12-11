import { availableParallelism } from 'node:os';

/**
 * Worker budget for each heavy Vitest pool (Workshop unit and Workers, Wiki,
 * Scripts, Catalog, Catalog Data) while root `check` runs up to eight tasks.
 * Locally up to three checks share one machine (several worktrees, pre-push), so each
 * pool takes a third of the cores. The CI runner runs one job at a time and
 * gives each pool half, so Workshop, the longest suite, keeps half the cores
 * once the others finish.
 */
export const vitestMaxWorkers = process.env.CI === 'true' ? '50%' : '33%';

/**
 * `VITEST_MAX_WORKERS` for every Vitest run the root test gate starts (`pnpm
 * test`, `check:test`, `check:affected`, `check:related`), heavy pool or not: a
 * third of the cores and at least two, since up to eight runs share the
 * machine. A caller's own value wins; an empty one counts as unset, as in a
 * shell's `${VITEST_MAX_WORKERS:-…}`.
 */
export function gateVitestMaxWorkers(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  cores: number = availableParallelism(),
): string {
  return environment.VITEST_MAX_WORKERS || String(Math.max(2, Math.round(cores / 3)));
}

/**
 * Workers for a workspace's probe project: suites that start workerd or
 * Miniflare, or run a Node subprocess under a capped heap. Each probe file
 * already drives its own runtime process and holds hundreds of megabytes, so
 * a probe pool runs one file at a time beside the unit pools. Vitest lets
 * `VITEST_MAX_WORKERS` override a configured `maxWorkers`, so each
 * `test:probes` script assigns this value itself.
 */
export const vitestProbeMaxWorkers = 1;

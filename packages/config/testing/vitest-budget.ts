/**
 * Worker budget for each heavy Vitest pool (Workshop unit and Workers, Wiki,
 * Scripts, Catalog, Catalog Data) while root `check` runs up to eight tasks.
 * Locally up to three checks share one machine (several worktrees, pre-push), so each
 * pool takes a third of the cores. The CI runner runs one job at a time and
 * gives each pool half, so Workshop, the longest suite, keeps half the cores
 * once the others finish.
 */
export const vitestMaxWorkers = process.env.CI === 'true' ? '50%' : '33%';

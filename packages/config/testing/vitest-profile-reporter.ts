import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Reporter, TestModule, Vitest } from 'vitest/node';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** One test case of a profiled run, as its last attempt ended. */
export type VitestProfileCase = Readonly<{
  name: string;
  state: string;
  duration: number;
  retryCount: number;
  flaky: boolean;
}>;

/** One test module: Vitest's own phase timings, in milliseconds. */
export type VitestProfileModule = Readonly<{
  file: string;
  project: string;
  state: string;
  /** The worker slot that ran the module; the highest seen is the workers the run used. */
  concurrencyId: number;
  environmentSetup: number;
  prepare: number;
  setup: number;
  /** Importing the module, transforms included, and running its suite callbacks. */
  collect: number;
  /** Tests and hooks. */
  tests: number;
  cases: readonly VitestProfileCase[];
}>;

export type VitestProfile = Readonly<{
  root: string;
  reason: string;
  pid: number;
  cpus: number;
  availableParallelism: number;
  vitestMaxWorkers: string | null;
  wallMs: number;
  projects: ReadonlyArray<Readonly<{ name: string; pool: string; maxWorkers: number; isolate: boolean }>>;
  modules: readonly VitestProfileModule[];
  unhandledErrors: number;
}>;

/**
 * Writes a JSON timing profile of each Vitest run into `directory`. The
 * shared configuration adds it only when `DAOYUAN_TEST_PROFILE_DIR` is set,
 * next to the default reporter; it never changes what runs.
 */
export class VitestProfileReporter implements Reporter {
  readonly #directory: string;
  #vitest: Vitest | undefined;
  #started = 0;

  constructor(directory: string) {
    this.#directory = directory;
  }

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
    this.#started = performance.now();
  }

  onTestRunEnd(testModules: ReadonlyArray<TestModule>, unhandledErrors: ReadonlyArray<unknown>, reason: string): void {
    const vitest = this.#vitest;
    if (!vitest) return;
    const root = vitest.config.root;
    const profile: VitestProfile = {
      root: relative(repositoryRoot, root) || '.',
      reason,
      pid: process.pid,
      cpus: cpus().length,
      availableParallelism: availableParallelism(),
      vitestMaxWorkers: process.env.VITEST_MAX_WORKERS ?? null,
      wallMs: Math.round(performance.now() - this.#started),
      projects: vitest.projects.map((project) => ({
        name: project.name,
        pool: project.config.pool,
        maxWorkers: project.config.maxWorkers,
        isolate: project.config.isolate,
      })),
      modules: testModules.map((module) => {
        const diagnostic = module.diagnostic();
        return {
          file: relative(repositoryRoot, module.moduleId),
          project: module.project.name,
          state: module.state(),
          concurrencyId: diagnostic.concurrencyId,
          environmentSetup: Math.round(diagnostic.environmentSetupDuration),
          prepare: Math.round(diagnostic.prepareDuration),
          setup: Math.round(diagnostic.setupDuration),
          collect: Math.round(diagnostic.collectDuration),
          tests: Math.round(diagnostic.duration),
          cases: Array.from(module.children.allTests(), (test) => {
            const testDiagnostic = test.diagnostic();
            return {
              name: test.fullName,
              state: test.result().state,
              duration: Math.round(testDiagnostic?.duration ?? 0),
              retryCount: testDiagnostic?.retryCount ?? 0,
              flaky: testDiagnostic?.flaky ?? false,
            };
          }),
        };
      }),
      unhandledErrors: unhandledErrors.length,
    };
    mkdirSync(this.#directory, { recursive: true });
    const name = `${profile.root.replaceAll(/[^A-Za-z0-9]+/gu, '-')}.${process.pid}.vitest.json`;
    writeFileSync(join(this.#directory, name), `${JSON.stringify(profile, null, 2)}\n`);
  }
}

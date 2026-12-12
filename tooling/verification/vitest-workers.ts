import { env, stdout } from 'node:process';

// Turbo dry runs supply an explicit cap before workspace packages are linked.
// Only a real test run without an override needs the shared worker budget.
stdout.write(env.VITEST_MAX_WORKERS
  || (await import('@daoyuan/config/testing/vitest-budget')).gateVitestMaxWorkers());

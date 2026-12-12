import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, expect, it, vi } from 'vitest';

import type { TestRunner } from '@daoyuan/effect-kit/testing';

const clock = vi.hoisted(() => ({ test: undefined as TestRunner | undefined }));
const mocks = vi.hoisted(() => ({
  scheduledMaintenance: vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined),
}));

// The Worker's scheduled pass runs on the kit's live runner; here that runner has a virtual clock.
vi.mock('@daoyuan/effect-kit/run', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/effect-kit/run')>();
  const { makeTestRunner } = await import('@daoyuan/effect-kit/testing');
  clock.test = makeTestRunner();
  return { ...original, liveRunner: clock.test.runner };
});
vi.mock('@/platform/providers/cloudflare/workflow-reconciliation', () => ({
  reconcileWorkshopWorkflows: vi.fn(async () => undefined),
}));
vi.mock('@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance', () => ({
  runWorkshopScheduledMaintenance: mocks.scheduledMaintenance,
}));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  installWorkshopFailureReporter: vi.fn(),
  reportWorkshopFailure: vi.fn(),
}));
vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
vi.mock('#workshop/provider/production-access', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/production-access.ts')).href,
));

import * as workerModule from '@/app/cloudflare-worker';

const worker = workerModule.default;

afterAll(async () => {
  await clock.test?.dispose();
});

it('aborts a two-hour pass that outlasts its budget with the named budget failure', async () => {
  if (worker.scheduled === undefined) throw new Error('Worker schedule unavailable');
  const test = clock.test!;
  let budget: AbortSignal | undefined;
  mocks.scheduledMaintenance.mockImplementationOnce(async (...args: unknown[]) => {
    budget = args[3] as AbortSignal;
    // Maintenance outlasts the pass budget on the virtual clock.
    await test.advance(await test.nextWakeUp());
  });
  const create = vi.fn(async () => ({}));

  await worker.scheduled({
    cron: '10 */2 * * *',
    scheduledTime: Date.parse('2026-09-25T04:10:00Z'),
  } as ScheduledController, {
    DAOYUAN_ENVIRONMENT: 'preview',
    WIKI_DATASETS: {},
    WIKI_CATALOG_POINTER: {},
    WIKI_PUBLICATION_WORKFLOW: { create },
  } as unknown as CloudflareEnv, { waitUntil() {} } as unknown as ExecutionContext);

  expect(budget?.reason).toMatchObject({ _tag: 'ScheduledPassBudgetExpired', reason: 'pass_budget_expired' });
  // Nothing starts after the budget: the scheduled Wiki runs wait for the next pass.
  expect(create).not.toHaveBeenCalled();
});

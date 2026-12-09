import type {
  WorkflowDelayFunction,
  WorkflowSleepDuration,
  WorkflowStep,
  WorkflowStepConfig,
  WorkflowStepContext,
} from 'cloudflare:workers';
import { env } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';

import {
  WorkshopPublicationStepEntrypoint,
  type PublicationStepRequest,
} from '@/platform/providers/cloudflare/workflows/publication-steps';
import vinextFetchHandlerStub from './vinext-fetch-handler-stub';

export type RecordedWorkflowStepCall = Readonly<{
  name: string;
  attempts: number;
  delays: number[];
}>;

export type RecordingWorkflowStepHarness = Readonly<{
  calls: RecordedWorkflowStepCall[];
  step: WorkflowStep;
  stepNames(): string[];
}>;

type WorkflowStepCallback = (
  ctx: WorkflowStepContext<WorkflowDelayFunction>,
) => Promise<unknown>;
type WorkflowRetryDelay =
  NonNullable<WorkflowStepConfig['retries']>['delay'];

const DEFAULT_RETRY_DELAY_MS = 1_000;

function resolveRetryDelayMs(
  delay: WorkflowRetryDelay,
  ctx: WorkflowStepContext<WorkflowDelayFunction>,
  error: Error,
): Promise<number> | number {
  const resolved = typeof delay === 'function'
    ? delay({ ctx, error })
    : delay ?? DEFAULT_RETRY_DELAY_MS;
  if (resolved instanceof Promise) {
    return resolved.then(normalizeDelayMs);
  }
  return normalizeDelayMs(resolved);
}

function normalizeDelayMs(delay: number | string): number {
  if (typeof delay === 'number') return delay;
  throw new Error(
    `Recording Workflow step harness only supports numeric delays, got ${delay}`,
  );
}

function createInvocationContext(): ExecutionContext {
  return {
    passThroughOnException() {},
    waitUntil(promise: Promise<unknown>) {
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Test harness: background work outcomes are asserted by the tests, not by waitUntil.
      void promise.catch(() => undefined);
    },
    props: {},
  } as unknown as ExecutionContext;
}

export function createWorkflowEntrypointTestContext(): ExecutionContext {
  const context: ExecutionContext = {
    passThroughOnException() {},
    waitUntil(promise: Promise<unknown>) {
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Test harness: background work outcomes are asserted by the tests, not by waitUntil.
      void promise.catch(() => undefined);
    },
    exports: {
      default: {
        fetch: (request: Request) => Promise.resolve(
          vinextFetchHandlerStub.fetch(request, undefined, context),
        ),
      },
      // A loopback RPC call is a separate invocation of the same Worker, and
      // its arguments and result cross the boundary as structured clones.
      WorkshopPublicationStepEntrypoint: {
        runStep: async (request: PublicationStepRequest) => structuredClone(
          await new WorkshopPublicationStepEntrypoint(
            createInvocationContext(),
            env as unknown as CloudflareEnv,
          ).runStep(structuredClone(request)),
        ),
      },
    },
  } as unknown as ExecutionContext;
  return context;
}

/**
 * Hand-driven WorkflowStep test double for the Cloudflare Workflow
 * entrypoints. Applies the same retry contract as the Workflows runtime
 * (initial attempt plus `retries.limit` retries, constant configured delay,
 * NonRetryableError short-circuits) while recording attempt counts and
 * requested retry and durable sleep delays instead of sleeping.
 */
export function createRecordingWorkflowStep(): RecordingWorkflowStepHarness {
  const recordedCalls: {
    name: string;
    attempts: number;
    delays: number[];
  }[] = [];

  async function doStep(
    name: string,
    config: WorkflowStepConfig,
    callback: WorkflowStepCallback,
  ): Promise<unknown> {
    const recorded = { name, attempts: 0, delays: [] as number[] };
    recordedCalls.push(recorded);
    const limit = config.retries?.limit ?? 0;
    for (let attempt = 1; ; attempt += 1) {
      recorded.attempts = attempt;
      const ctx = {
        step: { name, count: 1 },
        attempt,
        config: {
          ...(config.retries === undefined
            ? {}
            : {
              retries: {
                limit,
                ...(config.retries.backoff === undefined
                  ? {}
                  : { backoff: config.retries.backoff }),
              },
            }),
        },
      } as WorkflowStepContext<WorkflowDelayFunction>;
      try {
        return await callback(ctx);
      } catch (error) {
        if (error instanceof NonRetryableError || attempt > limit) {
          throw error;
        }
        recorded.delays.push(
          await resolveRetryDelayMs(
            config.retries?.delay ?? DEFAULT_RETRY_DELAY_MS,
            ctx,
            error as Error,
          ),
        );
      }
    }
  }

  async function sleepStep(
    name: string,
    duration: WorkflowSleepDuration,
  ): Promise<void> {
    recordedCalls.push({
      name,
      attempts: 0,
      delays: [normalizeDelayMs(duration)],
    });
  }

  const step = { do: doStep, sleep: sleepStep } as unknown as WorkflowStep;
  const calls = recordedCalls as RecordedWorkflowStepCall[];
  return Object.freeze({
    calls,
    step,
    stepNames: () => calls.map((call) => call.name),
  });
}

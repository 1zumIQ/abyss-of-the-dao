import type {
  WorkflowEvent,
  WorkflowStep,
} from 'cloudflare:workers';

export const env = {} as Cloudflare.Env;
/** Node tests have no ExecutionContext; deferred work still runs to completion. */
export function waitUntil(promise: Promise<unknown>): void {
  void promise;
}
export const tracing = {
  enterSpan<T>(_name: string, callback: (span: {
    setStatus(status: { code: 'error' }): void;
    setAttributes(attributes: Readonly<Record<string, string | number | boolean>>): void;
  }) => T): T {
    return callback({ setStatus() {}, setAttributes() {} });
  },
};

/** Node-test replacement for the Cloudflare Durable Object base class. */
export class DurableObject<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}

/** Node-test replacement for the Cloudflare RPC entrypoint base class. */
export class WorkerEntrypoint<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}

/**
 * Node-test replacement for the Cloudflare Workflow base class.
 *
 * Production code continues to compile against the generated
 * `cloudflare:workers` declarations. This runtime-only shell makes the real
 * entrypoint classes directly constructible in the fallback Vitest runner.
 */
export abstract class WorkflowEntrypoint<Env = unknown, Params = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  abstract run(
    event: Readonly<WorkflowEvent<Params>>,
    step: WorkflowStep,
  ): Promise<unknown>;
}

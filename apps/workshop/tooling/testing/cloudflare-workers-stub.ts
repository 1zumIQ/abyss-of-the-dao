import type {
  WorkflowEvent,
  WorkflowStep,
} from 'cloudflare:workers';

export const env = {} as Cloudflare.Env;
export const tracing = {
  enterSpan<T>(_name: string, callback: (span: { setAttributes(attributes: Record<string, unknown>): void }) => T): T {
    return callback({ setAttributes() {} });
  },
};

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

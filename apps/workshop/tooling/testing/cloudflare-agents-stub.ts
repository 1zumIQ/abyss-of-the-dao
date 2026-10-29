/**
 * Node-test replacements for the Agents SDK, which needs the Workers runtime.
 *
 * Production code compiles against the real `agents` and `@cloudflare/think`
 * declarations; these runtime shells only make the configured Agent and
 * Workflow classes constructible. Tests stub the SDK calls they observe.
 */
export class Think<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  runWorkflow(_workflowName: string, _params: unknown, _options?: unknown): Promise<string> {
    return Promise.reject(new Error('Stub Think.runWorkflow in the test'));
  }

  getWorkflow(_workflowId: string): unknown {
    return undefined;
  }
}

/** Skill sources record what they were built from, so tests can inspect them. */
export const skills = Object.freeze({
  fromManifest: (manifest: unknown) => ({ source: 'manifest', manifest }),
  r2: (bucket: unknown, options: unknown) => ({ source: 'r2', bucket, options }),
});

export class ThinkWorkflow<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;

  constructor(ctx: unknown, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}

export function getAgentByName(_namespace: unknown, _name: string): Promise<never> {
  return Promise.reject(new Error('Stub getAgentByName in the test'));
}

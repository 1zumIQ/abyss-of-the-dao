/**
 * Node-test replacements for the Agents SDK, which needs the Workers runtime.
 * The Vitest configurations whose suites construct Agent or Workflow classes
 * alias the Workers-only Agents, Think and Computer modules here.
 *
 * Production code compiles against the real `agents` and `@cloudflare/think`
 * declarations; these runtime shells only make the Agent and Workflow classes
 * constructible. Tests stub the SDK calls they observe.
 */
export class Workspace {}
export class CodemodeBackend {}

export class Think<Env = unknown> {
  protected readonly ctx: unknown;
  protected readonly env: Env;
  /** A constructed test Agent counts as started; the workerd suites run the real startup. */
  readonly lifecycle = { isStarted: () => true, start: () => Promise.resolve() };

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

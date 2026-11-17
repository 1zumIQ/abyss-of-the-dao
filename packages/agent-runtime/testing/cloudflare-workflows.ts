/**
 * Node-test replacement for `cloudflare:workflows`, which only the Workers
 * runtime provides. The Vitest configurations whose suites load Workflow
 * code alias `cloudflare:workflows` here; production code compiles against
 * the real declarations.
 */
export class NonRetryableError extends Error {
  constructor(message: string, name = 'NonRetryableError', options?: ErrorOptions) {
    super(message, options);
    this.name = name;
  }
}

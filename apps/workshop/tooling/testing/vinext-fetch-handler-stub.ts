/**
 * Test stub for `vinext/server/fetch-handler`. The real module re-exports a
 * `virtual:vinext-worker-entry` handler that only exists inside the vinext
 * Vite plugin pipeline, so the Cloudflare Workflow test runner aliases this
 * stub in when loading the worker entry module.
 */
type VinextFetchHandlerStub = (
  request: Request,
  environment: unknown,
  context: unknown,
) => Promise<Response> | Response;

const defaultFetch: VinextFetchHandlerStub = () => (
  new Response(null, { status: 204 })
);
let fetchStub = defaultFetch;

export function installVinextFetchHandlerStub(
  replacement: VinextFetchHandlerStub,
): void {
  fetchStub = replacement;
}

export function resetVinextFetchHandlerStub(): void {
  fetchStub = defaultFetch;
}

const vinextFetchHandlerStub = {
  fetch: (
    request: Request,
    environment: unknown,
    context: unknown,
  ) => fetchStub(request, environment, context),
};

export default vinextFetchHandlerStub;

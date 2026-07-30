/**
 * Test stub for `vinext/server/fetch-handler`. The real module re-exports a
 * `virtual:vinext-worker-entry` handler that only exists inside the vinext
 * Vite plugin pipeline, so the Cloudflare Workflow test runner aliases this
 * stub in when loading the worker entry module.
 */
const vinextFetchHandlerStub = {
  fetch: () => new Response('vinext fetch handler stub'),
};

export default vinextFetchHandlerStub;

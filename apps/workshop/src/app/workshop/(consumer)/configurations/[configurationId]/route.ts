const LEGACY_CONFIGURATION_REDIRECT_STATUS = 307;

/**
 * Compatibility endpoint for bookmarks created before V1 became local-only.
 * A Route Handler runs outside the layouts' Suspense boundaries, so this
 * remains an actual HTTP redirect instead of a streamed meta refresh.
 */
export function GET(): Response {
  return new Response(null, {
    status: LEGACY_CONFIGURATION_REDIRECT_STATUS,
    headers: {
      Location: '/workshop/configurations',
    },
  });
}

import 'server-only';

/**
 * Cloudflare can lazily populate and retain the fixed directory ISR entry.
 */
export function waitForWorkshopPublicDirectoryRequest(): Promise<void> {
  return Promise.resolve();
}

import 'server-only';

export type WorkshopRegistryFetch = (
  input: string,
  init: Readonly<{
    cache: 'force-cache' | 'no-store';
    signal: AbortSignal;
  }>,
) => Promise<Response>;

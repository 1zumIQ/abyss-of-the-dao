import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    /**
     * Where this run's builtin Wiki catalog listing lives once a test file
     * has produced it; see `cloudflare-workers.ts`.
     */
    builtinWikiCatalogListing: string;
  }
}

/**
 * Vitest global setup: a directory that lives exactly as long as this run,
 * so the listing one test file writes is never read by a later run with
 * other sources.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wiki-catalog-'));
  project.provide('builtinWikiCatalogListing', join(directory, 'listing.json'));
  return () => rm(directory, { recursive: true, force: true });
}

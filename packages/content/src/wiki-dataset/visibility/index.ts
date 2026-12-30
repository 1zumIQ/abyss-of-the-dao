'use client';

import useSWR from 'swr';

import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { readWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility-request';

/**
 * The answer is `no-store`, so every read reaches the Wiki Worker, and a link
 * that turns stale opens a 404 as it can between any two reads. A network
 * failure is retried twice, not for as long as the page stays open.
 */
const VISIBILITY_READS = { errorRetryCount: 2, revalidateOnFocus: false, dedupingInterval: 60_000 } as const;

/**
 * Whether the Wiki answers a visibility path with 204. A stored page is the same whatever a switch says, so it hides
 * what the switch governs until then. Null asks nothing.
 */
export function useWikiVisibility(path: string | null): boolean {
  const { data, error } = useSWR<boolean, Error>(path, readWikiVisibility, VISIBILITY_READS);
  return error === undefined && data === true;
}

/** Stored Wiki and Workshop pages reveal links only after the Wiki admits browsing. */
export function useWorkshopWikiVisibility(check = true): boolean {
  return useWikiVisibility(check ? WORKSHOP_WIKI_VISIBILITY_PATH : null);
}

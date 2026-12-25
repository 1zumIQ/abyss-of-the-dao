'use client';

import * as Effect from 'effect/Effect';
import { useMemo } from 'react';
import useSWR from 'swr';
import * as z from 'zod';

import { useWorkshopWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import { workshopEntryEmbedPath } from '@daoyuan/content/wiki-dataset/routes';
import { WORKSHOP_WIKI_ID_PREFIX, workshopEntryId } from '@daoyuan/content/workshop-identity';
import type { ConsumerEntryEmbedResolver } from '@daoyuan/registry/action-slots';
import { portStep } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createWorkshopDataRetryConfiguration, requestWorkshopData } from '@daoyuan/workshop-client/data';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
  type WikiPackagePublication,
} from '@/app/workshop/_lib/wiki-package-publication';

/** Null when the answer cannot be decoded, such as a shared copy in an earlier shape, or names another package. */
function readWikiPackagePublication(packageId: string): Promise<WikiPackagePublication | null> {
  return runPromise(Effect.map(portStep(() => requestWorkshopData(
    wikiPackagePublicationApiPath(packageId),
    z.unknown(),
    { subsystem: 'registry', operation: 'get_wiki_package_publication' },
    { cache: 'default', credentials: 'omit' },
  )), (envelope) => {
    const decoded = wikiPackagePublicationCodec.safeDecode(envelope);
    return decoded.success && decoded.data.data.packageId === packageId ? decoded.data.data : null;
  }));
}

/**
 * What the Wiki serves of the package now; null while unknown or unreadable,
 * which callers treat as not published. Read after load so the stored
 * package page never carries it.
 */
export function useWikiPackagePublication(packageId: string): WikiPackagePublication | null {
  const independent = useEmbedMode() === 'independent';
  const visible = useWorkshopWikiVisibility(independent);
  // Public pages have no Workshop data provider to supply its retry policy.
  const runner = useEffectRunner();
  const retryConfiguration = useMemo(() => createWorkshopDataRetryConfiguration(runner), [runner]);
  const state = useSWR(
    visible ? ['workshop-data', 'wiki', 'package-publication', packageId] as const : null,
    () => readWikiPackagePublication(packageId),
    { ...retryConfiguration, revalidateOnFocus: false },
  );
  return visible && state.error === undefined ? state.data ?? null : null;
}

/**
 * Registry's resolver for one release: the Wiki embed of each entry whose
 * public document was written against a release with the same content of the
 * entry as this one. An entry whose content differs keeps Registry's raw
 * preview. Only on the independent site: inside a Tavern frame a Wiki link
 * would navigate that frame, so the Tavern keeps Registry's own preview.
 */
export function useWikiEntryEmbed(packageId: string, version: string): ConsumerEntryEmbedResolver {
  const publication = useWikiPackagePublication(packageId);
  return useMemo(() => {
    const embeds = new Map((publication?.entries ?? [])
      .filter((entry) => (entry.contentVersions ?? [entry.version]).includes(version))
      .map(({ entryId, kind }) => [
        workshopEntryId(entryId),
        workshopEntryEmbedPath(kind, `${WORKSHOP_WIKI_ID_PREFIX}${entryId}`),
      ]));
    return (entryId) => embeds.get(entryId) ?? null;
  }, [publication, version]);
}

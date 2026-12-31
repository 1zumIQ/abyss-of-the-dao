'use client';

import * as Effect from 'effect/Effect';
import { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import * as z from 'zod';

import { useWorkshopWikiVisibilityState } from '@daoyuan/content/wiki-dataset/visibility';
import type { ConsumerEntryEmbedResolver } from '@daoyuan/registry/action-slots';
import { portStep } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createWorkshopDataRetryConfiguration, requestWorkshopData } from '@daoyuan/workshop-client/data';
import { resolveEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import {
  decodeWikiPackagePublication,
  wikiEntryEmbedForRelease,
  wikiPackagePublicationApiPath,
  type WikiPackagePublication,
} from '@daoyuan/domain/wiki-package-publication';

/** Null when the answer cannot be decoded, such as a shared copy in an earlier shape, or names another package. */
function readWikiPackagePublication(packageId: string): Promise<WikiPackagePublication | null> {
  return runPromise(Effect.map(portStep(() => requestWorkshopData(
    wikiPackagePublicationApiPath(packageId),
    z.unknown(),
    { subsystem: 'registry', operation: 'get_wiki_package_publication' },
    { cache: 'default', credentials: 'omit' },
  )), (envelope) => decodeWikiPackagePublication(packageId, envelope)));
}

/**
 * Undefined while either public lookup is pending, null on refusal or failure.
 * The stored package page carries no Wiki publication state.
 */
export function useWikiPackagePublication(packageId: string): WikiPackagePublication | null | undefined {
  // The layout hook reports the server's top-level default during hydration.
  // SWR can already send a request then, so consult the actual host.
  const visible = useWorkshopWikiVisibilityState(resolveEmbedMode() === 'independent');
  // Public pages have no Workshop data provider to supply its retry policy.
  const runner = useEffectRunner();
  const retryConfiguration = useMemo(() => createWorkshopDataRetryConfiguration(runner), [runner]);
  const state = useSWR(
    visible ? ['workshop-data', 'wiki', 'package-publication', packageId] as const : null,
    () => readWikiPackagePublication(packageId),
    { ...retryConfiguration, revalidateOnFocus: false },
  );
  if (visible === undefined) return undefined;
  return visible && state.error === undefined ? state.data : null;
}

/**
 * Registry's resolver for one release: the Wiki embed of each entry whose
 * public document was written against a release with the same content of the
 * entry as this one. An entry whose content differs keeps Registry's raw
 * embed. Only on the independent site: inside a Tavern frame a Wiki link
 * would navigate that frame, so the Tavern keeps Registry's own preview.
 */
export function useWikiEntryEmbed(packageId: string, version: string): ConsumerEntryEmbedResolver {
  const publication = useWikiPackagePublication(packageId);
  return useCallback((entryId, kind) => publication === undefined
    ? undefined : wikiEntryEmbedForRelease(publication, version, entryId, kind), [publication, version]);
}

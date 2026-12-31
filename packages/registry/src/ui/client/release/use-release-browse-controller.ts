'use client';

import * as Effect from 'effect/Effect';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { CONSUMER_RELEASE_ASSET_PAGE_ITEMS } from '@daoyuan/registry/domain/release-content-pages';
import type {
  ConsumerReleaseAssetItemV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseContentViewV1,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseReadmePageV1,
  ConsumerReleaseStylePageV1,
  ReleaseBrowseIdentity,
} from '@daoyuan/registry/domain/release-browse';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { readReleaseBrowse } from '../release-browse';
import { loadReleasePreview, type ReleasePreview } from './release-previews';

type Section = Exclude<ConsumerReleaseContentViewV1, { kind: 'overview' | 'search' }>;

function firstImages(assets?: ConsumerReleaseContentV1['assets']) {
  if (!assets) return [];
  return Array.from({ length: assets.totalCount }, (_, index) => assets.items[index] ?? null);
}

export function releaseSectionFailure(error: unknown, packageId: string, operation: 'read_entry_preview' | 'read_release_content' = 'read_release_content') {
  return { ...workshopClientFailureDetails(error, { subsystem: 'registry', operation }), packageId };
}

type Failure = ReturnType<typeof releaseSectionFailure>;

/** The parent keys this controller by the exact release, including its document and availability. */
export function useReleaseBrowseController(identity: ReleaseBrowseIdentity | null, initial: ConsumerReleaseContentV1 | null) {
  const { status } = useWorkshopConsumerRegistry();
  const runner = useEffectRunner();
  const [overview, setOverview] = useState(initial);
  const [loadFailure, setLoadFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [entries, setEntries] = useState<ConsumerReleaseEntryPageV1 | null>(null);
  // Long labels can fill the byte budget before the page reaches its count limit.
  const entryOffsets = useRef<number[]>([]);
  const [styles, setStyles] = useState<ConsumerReleaseStylePageV1 | null>(null);
  const [images, setImages] = useState<(ConsumerReleaseAssetItemV1 | null)[] | null>(null);
  const initialImages = useMemo(() => firstImages(overview?.assets), [overview]);
  const assetSlots = images ?? initialImages;
  const [readmePage, setReadmePage] = useState<ConsumerReleaseReadmePageV1 | null>(null);
  const [readmeOffsets, setReadmeOffsets] = useState<number[]>([]);
  const [preview, setPreview] = useState<ReleasePreview | null>(null);
  const [pendingViews, setPendingViews] = useState<ReadonlySet<Section['kind']>>(() => new Set());
  const [failures, setFailures] = useState<Partial<Record<Section['kind'], { view: Section; details: Failure }>>>({});
  const lifetime = useRef<Lifetime | null>(null);
  const active = useRef(new Map<Section['kind'], { view: Section; read: Lifetime }>());

  // No read on hydration. Only a missing or differently pinned first page needs HTTP.
  useScopedEffect(() => {
    if (overview || !identity || status !== 'ready') return undefined;
    return readReleaseBrowse(identity, { kind: 'overview' }).pipe(
      Effect.match({
        onFailure: (error) => setLoadFailure(releaseSectionFailure(error, identity.packageId)),
        onSuccess: ({ projection }) => setOverview(projection),
      }),
    );
  }, [identity, status, overview, attempt]);

  // The gallery can already be over a missing page when the Index becomes
  // ready. Its first passive effect needs a live owner for that read.
  useLayoutEffect(() => {
    if (status !== 'ready') return undefined;
    const owner = lifetime.current = createLifetime(runner);
    return () => owner.close();
  }, [runner, status]);

  const invalidate = (kind: Section['kind']) => {
    active.current.get(kind)?.read.close();
    setFailures(current => current[kind] ? { ...current, [kind]: undefined } : current);
  };

  const hidePreview = () => {
    invalidate('entry-detail');
    invalidate('style-detail');
    setPreview(null);
  };

  /** Each section owns its read and retry. Only the current dialog can complete. */
  const query = (view: Section) => {
    const owner = lifetime.current;
    if (!identity || !owner || owner.closed) return;
    const reads = active.current;
    const current = reads.get(view.kind)?.view;
    if (view.kind === 'assets' && current?.kind === 'assets' && current.offset === view.offset) return;
    if (view.kind === 'entry-detail' || view.kind === 'style-detail') hidePreview();
    else invalidate(view.kind);
    const read = owner.child();
    reads.set(view.kind, { view, read });
    setPendingViews(new Set(reads.keys()));
    read.defer(() => {
      reads.delete(view.kind);
      setPendingViews(new Set(reads.keys()));
    });
    read.await(readReleaseBrowse(identity, view).pipe(
      Effect.flatMap((result) => loadReleasePreview(result).pipe(Effect.map((opened) => ({ result, opened })))),
    ), (outcome) => {
      if (read.closed) return;
      read.close();
      if (outcome.kind === 'failed') {
        const details = releaseSectionFailure(outcome.error, identity.packageId);
        setFailures(current => ({ ...current, [view.kind]: { view, details } }));
        return;
      }
      const { result, opened } = outcome.value;
      if (result.kind === 'entries') {
        const history = entryOffsets.current;
        if (result.projection.offset === history.at(-2)) history.pop();
        else history.push(result.projection.offset);
        setEntries(result.projection);
      }
      if (result.kind === 'styles') setStyles(result.projection);
      if (result.kind === 'readme' && result.projection.page) {
        const { offset } = result.projection.page;
        setReadmeOffsets(history => offset === history.at(-2) ? history.slice(0, -1) : [...history, offset]);
        setReadmePage(result.projection);
      }
      if (result.kind === 'assets') {
        const { items, offset } = result.projection;
        setImages((previous) => {
          const merged = (previous ?? initialImages).slice();
          items.forEach((item, index) => { merged[offset + index] = item; });
          return merged;
        });
      }
      if (opened) setPreview(() => opened);
    });
  };

  return {
    overview,
    expired: status === 'expired',
    loadFailure,
    retry: () => { setLoadFailure(null); setAttempt((value) => value + 1); },
    failures,
    retrySection: query,
    entryPage: entries ?? overview?.entries,
    stylePage: styles ?? overview?.styles,
    assetSlots,
    readmePage,
    preview,
    readmeOffsets,
    pendingViews,
    ensureAssetItems(index: number) {
      if (assetSlots[index] !== null) return;
      const offset = Math.floor(index / CONSUMER_RELEASE_ASSET_PAGE_ITEMS) * CONSUMER_RELEASE_ASSET_PAGE_ITEMS;
      query({ kind: 'assets', offset });
    },
    showReadmeContinuation(offset: number) {
      query({ kind: 'readme', offset });
    },
    showPreviousReadme() {
      if (readmeOffsets.length === 1) {
        invalidate('readme');
        setReadmeOffsets([]);
        setReadmePage(null);
        return;
      }
      const offset = readmeOffsets.at(-2);
      if (offset !== undefined) query({ kind: 'readme', offset });
    },
    showNextReadme() {
      const offset = readmePage?.page?.nextOffset;
      if (offset != null) query({ kind: 'readme', offset });
    },
    showEntryPage(destination: number | 'previous') {
      hidePreview();
      const offset = destination === 'previous' ? entryOffsets.current.at(-2) ?? 0 : destination;
      if (offset === 0) {
        invalidate('entries');
        entryOffsets.current = [];
        setEntries(null);
      } else {
        query({ kind: 'entries', offset });
      }
    },
    showEntryDetail(entryId: string, collection?: 'opening-presets') {
      query({ kind: 'entry-detail', entryId, collection });
    },
    showStylePage(offset: number) {
      hidePreview();
      if (offset === 0) { invalidate('styles'); setStyles(null); }
      else query({ kind: 'styles', offset });
    },
    showStyleDetail(path: string) {
      query({ kind: 'style-detail', path });
    },
    hidePreview,
  } as const;
}

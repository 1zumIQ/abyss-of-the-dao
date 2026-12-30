'use client';

import * as Effect from 'effect/Effect';
import { useEffect, useRef, useState } from 'react';

import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { useEffectRunner } from '@daoyuan/effect-kit/react';

import {
  WorkshopConsumerReleaseContentCancelledError,
  WorkshopConsumerReleaseContentError,
} from '@daoyuan/registry/client';
import { CONSUMER_RELEASE_ASSET_PAGE_ITEMS } from '@daoyuan/registry/domain/release-content-pages';
import type {
  ConsumerReleaseAssetItemV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseContentViewV1 as ReleaseContentView,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseReadmePageV1,
  ConsumerReleaseStylePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import {
  useWorkshopConsumerRegistry,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { releaseContentFailureDetails } from './release-content-failure';
import { loadReleasePreview, type ReleasePreview } from './release-previews';

type ReleaseDocumentLoadState =
  | Readonly<{ status: 'idle' | 'loading'; overview: null }>
  | Readonly<{ status: 'error' | 'expired'; overview: null; failure: WorkshopFailureDetailsData }>
  | Readonly<{ status: 'ready'; overview: ConsumerReleaseContentV1 }>;

type ReleaseContentViewKind = ReleaseContentView['kind'];

/** What a view read reports back: whether its page was shown, and when it ended in any way. */
type ViewReadHandlers = Readonly<{
  onAccepted?: () => void;
  onSettled?: () => void;
}>;

function initialEntryPage(
  overview: ConsumerReleaseContentV1,
): ConsumerReleaseEntryPageV1 {
  return {
    packageId: overview.packageId,
    version: overview.version,
    offset: 0,
    items: overview.entries.items,
    totalCount: overview.entries.totalCount,
    nextOffset: overview.entries.truncated
      ? overview.entries.items.length
      : null,
  };
}

/** Asset slot in full inventory order; null means that page has not loaded. */
type ConsumerReleaseAssetSlots = readonly (ConsumerReleaseAssetItemV1 | null)[];

function initialAssetSlots(
  overview: ConsumerReleaseContentV1,
): ConsumerReleaseAssetSlots {
  const slots: (ConsumerReleaseAssetItemV1 | null)[] = Array.from(
    { length: overview.assets.totalCount },
    () => null,
  );
  overview.assets.items.forEach((item, index) => {
    slots[index] = item;
  });
  return slots;
}

function initialStylePage(
  overview: ConsumerReleaseContentV1,
): ConsumerReleaseStylePageV1 {
  return {
    packageId: overview.packageId,
    version: overview.version,
    offset: 0,
    items: overview.styles.items,
    totalCount: overview.styles.totalCount,
    nextOffset: overview.styles.truncated
      ? overview.styles.items.length
      : null,
  };
}

export function useReleaseDocumentController(
  packageId: string,
  version: string,
) {
  const { releaseContent } = useWorkshopConsumerRegistry();
  const runner = useEffectRunner();
  /** The overview load's lifetime; every view read is nested in it. */
  const loadLifetime = useRef<Lifetime | null>(null);
  const viewLifetimes = useRef(new Map<ReleaseContentViewKind, Lifetime>());
  const [loadState, setLoadState] = useState<ReleaseDocumentLoadState>({
    status: 'idle',
    overview: null,
  });
  const [entryPage, setEntryPage] = useState<ConsumerReleaseEntryPageV1 | null>(null);
  const assetSlotsRef = useRef<ConsumerReleaseAssetSlots>([]);
  const pendingAssetOffsetsRef = useRef<ReadonlySet<number>>(new Set());
  const [assetSlots, setAssetSlots] = useState<ConsumerReleaseAssetSlots>([]);
  const [stylePage, setStylePage] = useState<ConsumerReleaseStylePageV1 | null>(null);
  const [readmePage, setReadmePage] = useState<ConsumerReleaseReadmePageV1 | null>(null);
  const [preview, setPreview] = useState<ReleasePreview | null>(null);
  const [readmeOffsets, setReadmeOffsets] = useState<number[]>([]);
  const [pendingViews, setPendingViews] = useState<ReadonlySet<
    ReleaseContentViewKind
  >>(() => new Set());
  const [viewFailure, setViewFailure] = useState<WorkshopFailureDetailsData | null>(null);
  useEffect(() => () => {
    // Closing the load interrupts it and every view read nested in it.
    loadLifetime.current?.close();
  }, []);

  const invalidateView = (kind: ReleaseContentViewKind): void => {
    viewLifetimes.current.get(kind)?.close();
  };

  /** Load the overview and initial pages once, allowing a retry after failure. */
  const load = (): void => {
    if (loadState.status === 'ready' || loadState.status === 'loading') return;
    loadLifetime.current?.close();
    const lifetime = createLifetime(runner);
    loadLifetime.current = lifetime;
    setViewFailure(null);
    setLoadState({ status: 'loading', overview: null });
    lifetime.await(portStep((signal) => releaseContent.open(packageId, version, { signal })), (outcome) => {
      if (lifetime.closed) return;
      if (outcome.kind === 'failed') {
        const { error } = outcome;
        if (error instanceof WorkshopConsumerReleaseContentCancelledError) return;
        setLoadState({
          status: error instanceof WorkshopConsumerReleaseContentError
            && error.workerCode === 'SNAPSHOT_EXPIRED'
            ? 'expired'
            : 'error',
          overview: null,
          failure: releaseContentFailureDetails(error, 'load_release_document', packageId),
        });
        return;
      }
      const overview = outcome.value;
      setLoadState({ status: 'ready', overview });
      setEntryPage(initialEntryPage(overview));
      assetSlotsRef.current = initialAssetSlots(overview);
      pendingAssetOffsetsRef.current = new Set();
      setAssetSlots(assetSlotsRef.current);
      setStylePage(initialStylePage(overview));
      setReadmePage(null);
      setPreview(null);
      setReadmeOffsets([]);
    });
  };

  /**
   * Reads one view page in its own lifetime, nested in the load: a newer read
   * of the same kind or an invalidation closes it, and so does the load.
   */
  const query = (view: ReleaseContentView, { onAccepted, onSettled }: ViewReadHandlers = {}): void => {
    const lifecycle = loadLifetime.current;
    if (!lifecycle || lifecycle.closed) {
      onSettled?.();
      return;
    }
    const expected = view.kind;
    invalidateView(expected);
    const read = lifecycle.child();
    const active = viewLifetimes.current;
    active.set(expected, read);
    setViewFailure(null);
    setPendingViews(new Set(active.keys()));
    // One cleanup path for completion, replacement, dismissal and unmount.
    read.defer(() => {
      active.delete(expected);
      setPendingViews(new Set(active.keys()));
      onSettled?.();
    });
    read.await(portStep((signal) => releaseContent.query(packageId, version, view, { signal })).pipe(
      Effect.flatMap((result) => loadReleasePreview(result).pipe(Effect.map((opened) => ({ result, opened })))),
    ), (outcome) => {
      if (read.closed) return;
      // Release the read and commit its page in the same turn, so a loading
      // backdrop can hand off to the dialog without an empty frame.
      read.close();
      if (outcome.kind === 'failed') {
        if (!(outcome.error instanceof WorkshopConsumerReleaseContentCancelledError)) {
          setViewFailure(releaseContentFailureDetails(outcome.error, 'query_release_document', packageId));
        }
        return;
      }
      const { result, opened } = outcome.value;

      if (result.kind === 'entries') setEntryPage(result.projection);
      if (result.kind === 'assets') {
        const merged = assetSlotsRef.current.slice();
        result.projection.items.forEach((item, index) => {
          merged[result.projection.offset + index] = item;
        });
        assetSlotsRef.current = merged;
        setAssetSlots(merged);
      }
      if (result.kind === 'readme') setReadmePage(result.projection);
      if (result.kind === 'styles') setStylePage(result.projection);
      if (opened) setPreview(() => opened);
      onAccepted?.();
    });
  };

  const overview = loadState.status === 'ready' ? loadState.overview : null;

  const showReadmeContinuation = (offset: number): void => {
    setReadmeOffsets([offset]);
    query({ kind: 'readme', offset });
  };
  const showPreviousReadme = (): void => {
    if (readmeOffsets.length === 1) {
      invalidateView('readme');
      setReadmeOffsets([]);
      setReadmePage(null);
      return;
    }
    const previous = readmeOffsets.at(-2);
    if (previous === undefined) return;
    query({ kind: 'readme', offset: previous }, {
      onAccepted: () => setReadmeOffsets((offsets) => offsets.slice(0, -1)),
    });
  };
  const showNextReadme = (): void => {
    const next = readmePage?.page?.nextOffset;
    if (next === null || next === undefined) return;
    query({ kind: 'readme', offset: next }, {
      onAccepted: () => setReadmeOffsets((offsets) => [...offsets, next]),
    });
  };

  const hidePreview = (): void => {
    invalidateView('entry-detail');
    invalidateView('style-detail');
    setPreview(null);
  };
  const showEntryPage = (offset: number): void => {
    hidePreview();
    query({ kind: 'entries', offset });
  };
  const showEntryDetail = (entryId: string, collection?: 'opening-presets'): void => {
    hidePreview();
    query({ kind: 'entry-detail', entryId, collection });
  };
  const showStylePage = (offset: number): void => {
    hidePreview();
    query({ kind: 'styles', offset });
  };
  const showStyleDetail = (path: string): void => {
    hidePreview();
    query({ kind: 'style-detail', path });
  };
  /**
 * Fill remaining asset pages from the first missing slot, deduplicating in-flight reads and respecting
 * cancellation.
 */
  const ensureAssetItems = (): void => {
    const lifecycle = loadLifetime.current;
    if (!lifecycle || lifecycle.closed) return;
    const gapIndex = assetSlotsRef.current.indexOf(null);
    if (gapIndex < 0) return;
    const offset = Math.floor(
      gapIndex / CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
    ) * CONSUMER_RELEASE_ASSET_PAGE_ITEMS;
    if (pendingAssetOffsetsRef.current.has(offset)) return;
    pendingAssetOffsetsRef.current = new Set(
      pendingAssetOffsetsRef.current,
    ).add(offset);
    query({ kind: 'assets', offset }, {
      // An accepted page may leave a later gap: read on from the next one.
      onAccepted: ensureAssetItems,
      onSettled: () => {
        const remaining = new Set(pendingAssetOffsetsRef.current);
        remaining.delete(offset);
        pendingAssetOffsetsRef.current = remaining;
      },
    });
  };

  return {
    loadState,
    overview,
    viewFailure,
    entryPage,
    stylePage,
    assetSlots,
    readmePage,
    preview,
    readmeOffsets,
    pendingViews,
    load,
    ensureAssetItems,
    showReadmeContinuation,
    showPreviousReadme,
    showNextReadme,
    showEntryPage,
    showEntryDetail,
    showStylePage,
    showStyleDetail,
    hidePreview,
  } as const;
}

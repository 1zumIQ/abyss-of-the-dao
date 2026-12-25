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
  ConsumerReleaseEntryDetailPageV1,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseReadmePageV1,
  ConsumerReleaseStyleDetailPageV1,
  ConsumerReleaseStylePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import {
  useWorkshopConsumerRegistry,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portStep } from '@daoyuan/effect-kit/ports';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { releaseContentFailureDetails } from './release-content-failure';

type ReleaseDocumentLoadState =
  | Readonly<{ status: 'idle' | 'loading'; overview: null }>
  | Readonly<{ status: 'error' | 'expired'; overview: null; failure: WorkshopFailureDetailsData }>
  | Readonly<{ status: 'ready'; overview: ConsumerReleaseContentV1 }>;

type ReleaseContentViewKind = ReleaseContentView['kind'];

/**
 * The dialog each detail opens in. Its code loads beside the detail, and the
 * detail is shown once both arrived: code that cannot load fails this read in
 * place instead of the page.
 */
const DETAIL_DIALOGS: Partial<Record<ReleaseContentViewKind, () => Promise<unknown>>> = {
  'entry-detail': () => import('./EntryModal'),
  'style-detail': () => import('./StyleModal'),
};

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
  const requestEpoch = useRef(0);
  const viewEpochs = useRef<Record<ReleaseContentViewKind, number>>({
    entries: 0,
    assets: 0,
    readme: 0,
    styles: 0,
    'entry-detail': 0,
    'style-detail': 0,
  });
  const viewLifetimes = useRef<Record<
    ReleaseContentViewKind,
    Lifetime | null
  >>({
    entries: null,
    assets: null,
    readme: null,
    styles: null,
    'entry-detail': null,
    'style-detail': null,
  });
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
  const [entryDetail, setEntryDetail] = useState<
    ConsumerReleaseEntryDetailPageV1 | null
  >(null);
  const [styleDetail, setStyleDetail] = useState<
    ConsumerReleaseStyleDetailPageV1 | null
  >(null);
  const [readmeOffsets, setReadmeOffsets] = useState<number[]>([]);
  const [entryDetailOffsets, setEntryDetailOffsets] = useState<number[]>([]);
  const [styleDetailOffsets, setStyleDetailOffsets] = useState<number[]>([]);
  const [pendingViews, setPendingViews] = useState<ReadonlySet<
    ReleaseContentViewKind
  >>(() => new Set());
  const [viewFailure, setViewFailure] = useState<WorkshopFailureDetailsData | null>(null);
  useEffect(() => () => {
    requestEpoch.current += 1;
    // Closing the load interrupts it and every view read nested in it.
    loadLifetime.current?.close();
  }, []);

  const invalidateView = (kind: ReleaseContentViewKind): void => {
    viewEpochs.current[kind] += 1;
    viewLifetimes.current[kind]?.close();
    viewLifetimes.current[kind] = null;
    setPendingViews((current) => {
      const next = new Set(current);
      next.delete(kind);
      return next;
    });
  };

  /**
 * Idempotently load overview, README preview, and initial inventory pages after mount. Calls while ready or
 * loading do nothing; calls after failure retry.
 */
  const load = (): void => {
    if (loadState.status === 'ready' || loadState.status === 'loading') return;
    const epoch = ++requestEpoch.current;
    loadLifetime.current?.close();
    const lifetime = createLifetime(runner);
    loadLifetime.current = lifetime;
    setViewFailure(null);
    setLoadState({ status: 'loading', overview: null });
    lifetime.await(portStep((signal) => releaseContent.open(packageId, version, { signal })), (outcome) => {
      if (epoch !== requestEpoch.current) return;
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
      setEntryDetail(null);
      setStyleDetail(null);
      setReadmeOffsets([]);
      setEntryDetailOffsets([]);
      setStyleDetailOffsets([]);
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
    const epoch = ++viewEpochs.current[expected];
    viewLifetimes.current[expected]?.close();
    const read = lifecycle.child();
    viewLifetimes.current[expected] = read;
    setViewFailure(null);
    setPendingViews((current) => new Set(current).add(expected));
    const finish = Effect.sync(() => {
      if (viewLifetimes.current[expected] === read) {
        viewLifetimes.current[expected] = null;
      }
      if (viewEpochs.current[expected] === epoch) {
        setPendingViews((current) => {
          const next = new Set(current);
          next.delete(expected);
          return next;
        });
      }
      onSettled?.();
    });
    const loadDialog = DETAIL_DIALOGS[expected];
    const dialog = loadDialog === undefined ? Effect.void : importClientModule('registry_release_dialog', loadDialog).pipe(
      Effect.tapError((error) => Effect.sync(() => {
        reportWorkshopClientFailure(error, { subsystem: 'registry', operation: 'query_release_document' });
      })),
    );
    read.await(Effect.all([
      portStep((signal) => releaseContent.query(packageId, version, view, { signal })),
      dialog,
    ], { concurrency: 'unbounded' }).pipe(
      Effect.map(([result]) => result),
      Effect.ensuring(finish),
    ), (outcome) => {
      // The read's fiber has ended: detach its lifetime from the load's, or
      // every settled page would stay registered there until the load closes.
      read.close();
      if (outcome.kind === 'failed') {
        if (
          !(outcome.error instanceof WorkshopConsumerReleaseContentCancelledError)
          && viewEpochs.current[expected] === epoch
        ) {
          setViewFailure(releaseContentFailureDetails(outcome.error, 'query_release_document', packageId));
        }
        return;
      }
      const result = outcome.value;
      if (viewEpochs.current[expected] !== epoch) return;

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
      if (result.kind === 'entry-detail') setEntryDetail(result.projection);
      if (result.kind === 'style-detail') setStyleDetail(result.projection);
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

  const showEntryPage = (offset: number): void => {
    invalidateView('entry-detail');
    setEntryDetail(null);
    setEntryDetailOffsets([]);
    query({ kind: 'entries', offset });
  };
  const showEntryDetail = (entryId: string, offset = 0, collection?: 'opening-presets'): void => {
    invalidateView('style-detail');
    setStyleDetail(null);
    setStyleDetailOffsets([]);
    if (entryDetail?.entryId !== entryId) setEntryDetail(null);
    if (entryDetail?.entryId !== entryId || offset === 0) {
      setEntryDetailOffsets([0]);
    }
    query({ kind: 'entry-detail', entryId, offset, collection });
  };
  const hideEntryDetail = (): void => {
    invalidateView('entry-detail');
    setEntryDetail(null);
    setEntryDetailOffsets([]);
  };
  const showPreviousEntryDetail = (): void => {
    if (!entryDetail || entryDetail.presentation !== 'source') return;
    const previous = entryDetailOffsets.at(-2);
    if (previous === undefined) return;
    query({
      kind: 'entry-detail',
      entryId: entryDetail.entryId,
      offset: previous,
    }, {
      onAccepted: () => setEntryDetailOffsets((offsets) => offsets.slice(0, -1)),
    });
  };
  const showNextEntryDetail = (): void => {
    if (
      !entryDetail
      || entryDetail.presentation !== 'source'
      || entryDetail.page.nextOffset === null
    ) return;
    const next = entryDetail.page.nextOffset;
    query({
      kind: 'entry-detail',
      entryId: entryDetail.entryId,
      offset: next,
    }, {
      onAccepted: () => setEntryDetailOffsets((offsets) => [...offsets, next]),
    });
  };

  const showStylePage = (offset: number): void => {
    invalidateView('style-detail');
    setStyleDetail(null);
    setStyleDetailOffsets([]);
    query({ kind: 'styles', offset });
  };
  const showStyleDetail = (path: string, offset = 0): void => {
    invalidateView('entry-detail');
    setEntryDetail(null);
    setEntryDetailOffsets([]);
    if (styleDetail?.path !== path) setStyleDetail(null);
    if (styleDetail?.path !== path || offset === 0) setStyleDetailOffsets([0]);
    query({ kind: 'style-detail', path, offset });
  };
  const hideStyleDetail = (): void => {
    invalidateView('style-detail');
    setStyleDetail(null);
    setStyleDetailOffsets([]);
  };
  const showPreviousStyleDetail = (): void => {
    if (!styleDetail) return;
    const previous = styleDetailOffsets.at(-2);
    if (previous === undefined) return;
    query({
      kind: 'style-detail',
      path: styleDetail.path,
      offset: previous,
    }, {
      onAccepted: () => setStyleDetailOffsets((offsets) => offsets.slice(0, -1)),
    });
  };
  const showNextStyleDetail = (): void => {
    if (!styleDetail || styleDetail.page.nextOffset === null) return;
    const next = styleDetail.page.nextOffset;
    query({
      kind: 'style-detail',
      path: styleDetail.path,
      offset: next,
    }, {
      onAccepted: () => setStyleDetailOffsets((offsets) => [...offsets, next]),
    });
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
    entryDetail,
    styleDetail,
    readmeOffsets,
    entryDetailOffsets,
    styleDetailOffsets,
    pendingViews,
    load,
    ensureAssetItems,
    showReadmeContinuation,
    showPreviousReadme,
    showNextReadme,
    showEntryPage,
    showEntryDetail,
    hideEntryDetail,
    showPreviousEntryDetail,
    showNextEntryDetail,
    showStylePage,
    showStyleDetail,
    hideStyleDetail,
    showPreviousStyleDetail,
    showNextStyleDetail,
  } as const;
}

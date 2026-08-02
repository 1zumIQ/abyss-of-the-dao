'use client';

import { useEffect, useRef, useState } from 'react';

import {
  WorkshopConsumerReleaseContentCancelledError,
  WorkshopConsumerReleaseContentError,
  type WorkshopConsumerReleaseContentClient,
} from '@/modules/registry/client';
import {
  type ConsumerReleaseAssetPageV1,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseEntryDetailPageV1,
  type ConsumerReleaseEntryPageV1,
  type ConsumerReleaseReadmePageV1,
  type ConsumerReleaseStyleDetailPageV1,
  type ConsumerReleaseStylePageV1,
} from '@/modules/registry/domain/release-document-presentation';
import {
  useWorkshopConsumerRegistry,
} from '@/modules/registry/ui/client/session';

export type ConsumerReleaseDocumentLoadState =
  | Readonly<{
    status: 'idle' | 'loading' | 'error' | 'expired';
    overview: null;
  }>
  | Readonly<{ status: 'ready'; overview: ConsumerReleaseContentV1 }>;

type ReleaseContentView =
  | Readonly<{ kind: 'entries'; offset: number }>
  | Readonly<{ kind: 'assets'; offset: number }>
  | Readonly<{ kind: 'readme'; offset: number }>
  | Readonly<{ kind: 'styles'; offset: number }>
  | Readonly<{ kind: 'entry-detail'; entryId: string; offset: number }>
  | Readonly<{ kind: 'style-detail'; path: string; offset: number }>;

export type ReleaseContentViewKind = ReleaseContentView['kind'];
type ReleaseContentViewResult = Awaited<ReturnType<
  WorkshopConsumerReleaseContentClient['query']
>>;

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

function initialAssetPage(
  overview: ConsumerReleaseContentV1,
): ConsumerReleaseAssetPageV1 {
  return {
    packageId: overview.packageId,
    version: overview.version,
    offset: 0,
    items: overview.assets.items,
    totalCount: overview.assets.totalCount,
    nextOffset: overview.assets.truncated
      ? overview.assets.items.length
      : null,
  };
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

function matchesRequestedView(
  result: ReleaseContentViewResult,
  view: ReleaseContentView,
  packageId: string,
  version: string,
): boolean {
  if (
    result.kind !== view.kind
    || result.projection.packageId !== packageId
    || result.projection.version !== version
  ) return false;

  switch (view.kind) {
    case 'entries':
      return result.kind === 'entries'
        && result.projection.offset === view.offset;
    case 'assets':
      return result.kind === 'assets'
        && result.projection.offset === view.offset;
    case 'styles':
      return result.kind === 'styles'
        && result.projection.offset === view.offset;
    case 'readme':
      return result.kind === 'readme'
        && result.projection.page?.offset === view.offset;
    case 'entry-detail':
      return result.kind === 'entry-detail'
        && result.projection.entryId === view.entryId
        && result.projection.page.offset === view.offset;
    case 'style-detail':
      return result.kind === 'style-detail'
        && result.projection.path === view.path
        && result.projection.page.offset === view.offset;
  }
}

export function useConsumerReleaseDocumentController(
  packageId: string,
  version: string,
) {
  const { releaseContent } = useWorkshopConsumerRegistry();
  const lifecycleController = useRef<AbortController | null>(null);
  const requestEpoch = useRef(0);
  const viewEpochs = useRef<Record<ReleaseContentViewKind, number>>({
    entries: 0,
    assets: 0,
    readme: 0,
    styles: 0,
    'entry-detail': 0,
    'style-detail': 0,
  });
  const viewControllers = useRef<Record<
    ReleaseContentViewKind,
    AbortController | null
  >>({
    entries: null,
    assets: null,
    readme: null,
    styles: null,
    'entry-detail': null,
    'style-detail': null,
  });
  const [expanded, setExpanded] = useState(false);
  const [loadState, setLoadState] = useState<ConsumerReleaseDocumentLoadState>({
    status: 'idle',
    overview: null,
  });
  const [entryPage, setEntryPage] = useState<ConsumerReleaseEntryPageV1 | null>(null);
  const [assetPage, setAssetPage] = useState<ConsumerReleaseAssetPageV1 | null>(null);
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
  const [viewError, setViewError] = useState(false);

  useEffect(() => () => {
    requestEpoch.current += 1;
    lifecycleController.current?.abort();
    Object.values(viewControllers.current).forEach((controller) => {
      controller?.abort();
    });
  }, []);

  const invalidateView = (kind: ReleaseContentViewKind): void => {
    viewEpochs.current[kind] += 1;
    viewControllers.current[kind]?.abort();
    viewControllers.current[kind] = null;
    setPendingViews((current) => {
      const next = new Set(current);
      next.delete(kind);
      return next;
    });
  };

  const open = async (): Promise<void> => {
    if (loadState.status === 'ready') {
      setExpanded((current) => !current);
      return;
    }
    const epoch = ++requestEpoch.current;
    lifecycleController.current?.abort();
    const controller = new AbortController();
    lifecycleController.current = controller;
    setExpanded(true);
    setViewError(false);
    setLoadState({ status: 'loading', overview: null });
    try {
      const overview = await releaseContent.open(packageId, version, {
        signal: controller.signal,
      });
      if (epoch !== requestEpoch.current || controller.signal.aborted) return;
      setLoadState({ status: 'ready', overview });
      setEntryPage(initialEntryPage(overview));
      setAssetPage(initialAssetPage(overview));
      setStylePage(initialStylePage(overview));
      setReadmePage(null);
      setEntryDetail(null);
      setStyleDetail(null);
      setReadmeOffsets([]);
      setEntryDetailOffsets([]);
      setStyleDetailOffsets([]);
    } catch (error) {
      if (
        error instanceof WorkshopConsumerReleaseContentCancelledError
        || epoch !== requestEpoch.current
      ) return;
      setLoadState({
        status: error instanceof WorkshopConsumerReleaseContentError
          && error.workerCode === 'SNAPSHOT_EXPIRED'
          ? 'expired'
          : 'error',
        overview: null,
      });
    }
  };

  const query = async (view: ReleaseContentView): Promise<boolean> => {
    const lifecycle = lifecycleController.current;
    if (!lifecycle || lifecycle.signal.aborted) return false;
    const expected = view.kind;
    const epoch = ++viewEpochs.current[expected];
    viewControllers.current[expected]?.abort();
    const controller = new AbortController();
    viewControllers.current[expected] = controller;
    const abortForLifecycle = () => controller.abort();
    lifecycle.signal.addEventListener('abort', abortForLifecycle, { once: true });
    setViewError(false);
    setPendingViews((current) => new Set(current).add(expected));
    try {
      const result = await releaseContent.query(packageId, version, view, {
        signal: controller.signal,
      });
      if (
        lifecycle.signal.aborted
        || controller.signal.aborted
        || viewEpochs.current[expected] !== epoch
        || !matchesRequestedView(result, view, packageId, version)
      ) return false;

      if (result.kind === 'entries') setEntryPage(result.projection);
      if (result.kind === 'assets') setAssetPage(result.projection);
      if (result.kind === 'readme') setReadmePage(result.projection);
      if (result.kind === 'styles') setStylePage(result.projection);
      if (result.kind === 'entry-detail') setEntryDetail(result.projection);
      if (result.kind === 'style-detail') setStyleDetail(result.projection);
      return true;
    } catch (error) {
      if (
        !(error instanceof WorkshopConsumerReleaseContentCancelledError)
        && !lifecycle.signal.aborted
        && !controller.signal.aborted
        && viewEpochs.current[expected] === epoch
      ) {
        setViewError(true);
      }
      return false;
    } finally {
      lifecycle.signal.removeEventListener('abort', abortForLifecycle);
      if (viewControllers.current[expected] === controller) {
        viewControllers.current[expected] = null;
      }
      if (viewEpochs.current[expected] === epoch) {
        setPendingViews((current) => {
          const next = new Set(current);
          next.delete(expected);
          return next;
        });
      }
    }
  };

  const overview = loadState.status === 'ready' ? loadState.overview : null;
  const visibleEntryPage = overview
    ? entryPage ?? initialEntryPage(overview)
    : null;
  const visibleAssetPage = overview
    ? assetPage ?? initialAssetPage(overview)
    : null;
  const visibleStylePage = overview
    ? stylePage ?? initialStylePage(overview)
    : null;

  const showReadmeContinuation = (offset: number): void => {
    setReadmeOffsets([offset]);
    void query({ kind: 'readme', offset });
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
    void query({ kind: 'readme', offset: previous }).then((accepted) => {
      if (accepted) setReadmeOffsets((offsets) => offsets.slice(0, -1));
    });
  };
  const showNextReadme = (): void => {
    const next = readmePage?.page?.nextOffset;
    if (next === null || next === undefined) return;
    void query({ kind: 'readme', offset: next }).then((accepted) => {
      if (accepted) setReadmeOffsets((offsets) => [...offsets, next]);
    });
  };

  const showEntryPage = (offset: number): void => {
    invalidateView('entry-detail');
    setEntryDetail(null);
    setEntryDetailOffsets([]);
    void query({ kind: 'entries', offset });
  };
  const showEntryDetail = (entryId: string, offset = 0): void => {
    if (entryDetail?.entryId !== entryId) setEntryDetail(null);
    if (entryDetail?.entryId !== entryId || offset === 0) {
      setEntryDetailOffsets([0]);
    }
    void query({ kind: 'entry-detail', entryId, offset });
  };
  const hideEntryDetail = (): void => {
    invalidateView('entry-detail');
    setEntryDetail(null);
    setEntryDetailOffsets([]);
  };
  const showPreviousEntryDetail = (): void => {
    if (!entryDetail) return;
    const previous = entryDetailOffsets.at(-2);
    if (previous === undefined) return;
    void query({
      kind: 'entry-detail',
      entryId: entryDetail.entryId,
      offset: previous,
    }).then((accepted) => {
      if (accepted) {
        setEntryDetailOffsets((offsets) => offsets.slice(0, -1));
      }
    });
  };
  const showNextEntryDetail = (): void => {
    if (!entryDetail || entryDetail.page.nextOffset === null) return;
    const next = entryDetail.page.nextOffset;
    void query({
      kind: 'entry-detail',
      entryId: entryDetail.entryId,
      offset: next,
    }).then((accepted) => {
      if (accepted) setEntryDetailOffsets((offsets) => [...offsets, next]);
    });
  };

  const showStylePage = (offset: number): void => {
    invalidateView('style-detail');
    setStyleDetail(null);
    setStyleDetailOffsets([]);
    void query({ kind: 'styles', offset });
  };
  const showStyleDetail = (path: string, offset = 0): void => {
    if (styleDetail?.path !== path) setStyleDetail(null);
    if (styleDetail?.path !== path || offset === 0) setStyleDetailOffsets([0]);
    void query({ kind: 'style-detail', path, offset });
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
    void query({
      kind: 'style-detail',
      path: styleDetail.path,
      offset: previous,
    }).then((accepted) => {
      if (accepted) {
        setStyleDetailOffsets((offsets) => offsets.slice(0, -1));
      }
    });
  };
  const showNextStyleDetail = (): void => {
    if (!styleDetail || styleDetail.page.nextOffset === null) return;
    const next = styleDetail.page.nextOffset;
    void query({
      kind: 'style-detail',
      path: styleDetail.path,
      offset: next,
    }).then((accepted) => {
      if (accepted) setStyleDetailOffsets((offsets) => [...offsets, next]);
    });
  };

  return {
    expanded,
    loadState,
    overview,
    viewError,
    visibleEntryPage,
    visibleAssetPage,
    visibleStylePage,
    readmePage,
    entryDetail,
    styleDetail,
    readmeOffsets,
    entryDetailOffsets,
    styleDetailOffsets,
    pendingViews,
    open,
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
    showAssetPage: (offset: number) => void query({ kind: 'assets', offset }),
  } as const;
}

export type ConsumerReleaseDocumentController = ReturnType<
  typeof useConsumerReleaseDocumentController
>;

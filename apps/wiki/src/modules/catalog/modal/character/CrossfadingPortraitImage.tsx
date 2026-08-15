'use client';

import {
  type SyntheticEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import type { ModalOpeningImage } from '@/modules/catalog/modal/client';
import { ProgressiveImage } from '@/platform/image/client';

/* Covers animation:none/cancellation and unusually delayed WebView events. */
const PORTRAIT_CROSSFADE_FALLBACK_MS = 1_000;
const MAX_WARM_PORTRAITS = 3;

type PortraitTransitionState = {
  renderedSource?: PortraitAsset;
  renderedDeferOriginal: boolean;
  leavingSource?: PortraitAsset;
  leavingDeferOriginal?: boolean;
};

type CrossfadingPortraitImageProps = {
  source?: PortraitAsset;
  warmSources?: readonly PortraitAsset[];
  handoff?: ModalOpeningImage['handoff'];
  alt: string;
  className: string;
  fallback?: ReactNode;
  onError?: () => void;
  onPresentationComplete?: (source: PortraitAsset) => void;
};

function schedulePortraitWarmup(callback: () => void) {
  let idleId: number | undefined;
  let timeoutId: number | undefined;
  let nextFrameId: number | undefined;
  const currentFrameId = window.requestAnimationFrame(() => {
    nextFrameId = window.requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(callback, { timeout: 1_000 });
        return;
      }
      timeoutId = window.setTimeout(callback, 120);
    });
  });

  return () => {
    window.cancelAnimationFrame(currentFrameId);
    if (nextFrameId !== undefined) window.cancelAnimationFrame(nextFrameId);
    if (idleId !== undefined) window.cancelIdleCallback(idleId);
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  };
}

/**
 * Keeps the decoded active ProgressiveImage mounted when it becomes the
 * outgoing crossfade layer. Reusing the keyed layer avoids decoding/uploading
 * a second full-size image just to animate its departure.
 */
export function CrossfadingPortraitImage({
  source,
  warmSources = [],
  handoff,
  alt,
  className,
  fallback,
  onError,
  onPresentationComplete,
}: CrossfadingPortraitImageProps) {
  const [transitionState, setTransitionState] = useState<PortraitTransitionState>(() => ({
    renderedSource: source,
    renderedDeferOriginal: false,
  }));
  const warmedImagesRef = useRef(new Map<string, HTMLImageElement>());
  const [presentedUrls, setPresentedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const presentedUrlsRef = useRef<ReadonlySet<string>>(new Set());
  const rememberDecodedImage = useCallback((url: string, image: HTMLImageElement) => {
    const cache = warmedImagesRef.current;
    cache.delete(url);
    cache.set(url, image);
    while (cache.size > MAX_WARM_PORTRAITS) {
      const oldestUrl = Array.from(cache.keys()).find((candidate) => (
        !presentedUrlsRef.current.has(candidate)
      )) ?? cache.keys().next().value;
      if (!oldestUrl) break;
      cache.delete(oldestUrl);
    }
  }, []);
  const rememberPresentedUrl = useCallback((url: string) => {
    const current = presentedUrlsRef.current;
    const alreadyPresented = current.has(url);
    const next = new Set(current);
    next.delete(url);
    next.add(url);
    while (next.size > MAX_WARM_PORTRAITS) {
      const oldestUrl = next.keys().next().value;
      if (!oldestUrl) break;
      next.delete(oldestUrl);
    }
    presentedUrlsRef.current = next;
    if (!alreadyPresented) setPresentedUrls(next);
  }, []);

  const handleCurrentImageLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => {
    if (!source) return;
    rememberPresentedUrl(source.url);
    rememberDecodedImage(source.url, event.currentTarget);
  }, [rememberDecodedImage, rememberPresentedUrl, source]);

  useEffect(() => {
    if (
      source
      && presentedUrlsRef.current.has(source.url)
      && warmedImagesRef.current.has(source.url)
    ) {
      rememberPresentedUrl(source.url);
    }
  }, [rememberPresentedUrl, source]);

  let transition = transitionState;
  if (source?.url !== transitionState.renderedSource?.url) {
    const reducedMotion = typeof window !== 'undefined'
      && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    // Presented membership is updated together with the bounded strong-reference
    // cache, so render never has to read a mutable ref to decide this path.
    const originalAlreadyPresented = source ? presentedUrls.has(source.url) : false;
    transition = {
      renderedSource: source,
      renderedDeferOriginal: source ? !originalAlreadyPresented && !reducedMotion : false,
      leavingSource: reducedMotion ? undefined : transitionState.renderedSource,
      leavingDeferOriginal: reducedMotion
        ? undefined
        : transitionState.renderedDeferOriginal,
    };
    setTransitionState(transition);
  }

  const clearLeavingSource = useCallback((leavingUrl: string) => {
    setTransitionState((current) => current.leavingSource?.url === leavingUrl
      ? {
        ...current,
        renderedDeferOriginal: false,
        leavingSource: undefined,
        leavingDeferOriginal: undefined,
      }
      : current);
  }, []);

  useEffect(() => {
    if (!transition.leavingSource) return;
    const leavingUrl = transition.leavingSource.url;
    const timeout = window.setTimeout(
      () => clearLeavingSource(leavingUrl),
      PORTRAIT_CROSSFADE_FALLBACK_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [clearLeavingSource, transition.leavingSource]);

  useEffect(() => {
    // Portrait swaps own the compositor while the entering layer and frame
    // height are animating. Only start unrelated network/decode work after
    // that presentation has settled; rapid input therefore cancels at most
    // one pre-existing idle warmup instead of creating one per intermediate
    // portrait.
    if (transition.leavingSource) return;
    const cache = warmedImagesRef.current;
    const candidates = warmSources.filter((candidate, index) => (
      candidate.url !== source?.url
      && warmSources.findIndex((item) => item.url === candidate.url) === index
      && !cache.has(candidate.url)
    ));
    if (candidates.length === 0) return;

    let cancelled = false;
    let activeImage: HTMLImageElement | undefined;
    const cancelSchedule = schedulePortraitWarmup(() => {
      const warmNext = () => {
        if (cancelled) return;
        const candidate = candidates.shift();
        if (!candidate) return;

        const image = new window.Image();
        activeImage = image;
        const settle = async (loaded: boolean) => {
          if (activeImage !== image) return;
          if (loaded && typeof image.decode === 'function') {
            try {
              await image.decode();
            } catch {
              // A loaded image remains reusable when eager decode is unavailable.
            }
          }
          if (cancelled || activeImage !== image) return;
          activeImage = undefined;
          if (loaded) {
            rememberDecodedImage(candidate.url, image);
          }
          warmNext();
        };

        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.onload = () => void settle(true);
        image.onerror = () => void settle(false);
        image.src = candidate.url;
      };
      warmNext();
    });

    return () => {
      cancelled = true;
      cancelSchedule();
      if (!activeImage) return;
      activeImage.onload = null;
      activeImage.onerror = null;
      activeImage.src = '';
      activeImage = undefined;
    };
  }, [rememberDecodedImage, source?.url, transition.leavingSource, warmSources]);

  const currentSource = source?.url === transition.renderedSource?.url
    ? source
    : transition.renderedSource;
  useEffect(() => {
    if (!transition.leavingSource && currentSource) {
      onPresentationComplete?.(currentSource);
    }
  }, [currentSource, onPresentationComplete, transition.leavingSource]);
  const layers = [
    transition.leavingSource
      ? {
        source: transition.leavingSource,
        leaving: true,
        deferOriginal: transition.leavingDeferOriginal ?? false,
      }
      : undefined,
    {
      source: currentSource,
      leaving: false,
      deferOriginal: transition.renderedDeferOriginal,
    },
  ].filter((layer): layer is {
    source: PortraitAsset | undefined;
    leaving: boolean;
    deferOriginal: boolean;
  } => Boolean(layer));

  return layers.map((layer) => {
    const entering = !layer.leaving && Boolean(transition.leavingSource);
    const leavingUrl = transition.leavingSource?.url;
    return (
    <span
      key={layer.source?.url ?? 'portrait-fallback'}
      className={[
        'c-character-modal__media-image-layer',
        layer.leaving && 'c-character-modal__media-image-layer--leaving',
        entering && 'c-character-modal__media-image-layer--entering',
      ].filter(Boolean).join(' ')}
      aria-hidden={layer.leaving ? 'true' : undefined}
      onAnimationEnd={entering && leavingUrl ? (event) => {
        if (
          event.target === event.currentTarget
          && event.animationName === 'modal-portrait-enter'
        ) {
          clearLeavingSource(leavingUrl);
        }
      } : undefined}
    >
      <ProgressiveImage
        source={layer.source}
        handoff={layer.leaving ? undefined : handoff}
        preserveThumbnail={!layer.leaving}
        deferOriginal={layer.deferOriginal}
        alt={layer.leaving ? '' : alt}
        className={className}
        fallback={layer.leaving ? null : fallback}
        onLoad={layer.leaving ? undefined : handleCurrentImageLoad}
        onError={layer.leaving ? undefined : onError}
      />
    </span>
    );
  });
}

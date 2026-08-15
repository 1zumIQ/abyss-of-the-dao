'use client';

import { type ReactNode, useCallback, useEffect, useState } from 'react';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import type { ModalOpeningImage } from '@/modules/catalog/modal/client';
import { ProgressiveImage } from '@/platform/image/client';

/* Covers animation:none/cancellation and unusually delayed WebView events. */
const PORTRAIT_CROSSFADE_FALLBACK_MS = 1_000;

type PortraitTransitionState = {
  renderedSource?: PortraitAsset;
  leavingSource?: PortraitAsset;
};

type CrossfadingPortraitImageProps = {
  source?: PortraitAsset;
  handoff?: ModalOpeningImage['handoff'];
  alt: string;
  className: string;
  fallback?: ReactNode;
  onError?: () => void;
};

/**
 * Keeps the decoded active ProgressiveImage mounted when it becomes the
 * outgoing crossfade layer. Reusing the keyed layer avoids decoding/uploading
 * a second full-size image just to animate its departure.
 */
export function CrossfadingPortraitImage({
  source,
  handoff,
  alt,
  className,
  fallback,
  onError,
}: CrossfadingPortraitImageProps) {
  const [{ renderedSource, leavingSource }, setTransition] = useState<PortraitTransitionState>(() => ({
    renderedSource: source,
  }));

  if (source?.url !== renderedSource?.url) {
    setTransition({
      renderedSource: source,
      leavingSource: renderedSource,
    });
  }

  const clearLeavingSource = useCallback((leavingUrl: string) => {
    setTransition((current) => current.leavingSource?.url === leavingUrl
      ? { ...current, leavingSource: undefined }
      : current);
  }, []);

  useEffect(() => {
    if (!leavingSource) return;
    const leavingUrl = leavingSource.url;
    const timeout = window.setTimeout(
      () => clearLeavingSource(leavingUrl),
      PORTRAIT_CROSSFADE_FALLBACK_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [clearLeavingSource, leavingSource]);

  const currentSource = source?.url === renderedSource?.url ? source : renderedSource;

  const layers = [
    leavingSource ? { source: leavingSource, leaving: true } : undefined,
    { source: currentSource, leaving: false },
  ].filter((layer): layer is {
    source: PortraitAsset | undefined;
    leaving: boolean;
  } => Boolean(layer));

  return layers.map((layer) => (
    <span
      key={layer.source?.url ?? 'portrait-fallback'}
      className={[
        'c-character-modal__media-image-layer',
        layer.leaving && 'c-character-modal__media-image-layer--leaving',
      ].filter(Boolean).join(' ')}
      aria-hidden={layer.leaving ? 'true' : undefined}
      onAnimationEnd={layer.leaving ? (event) => {
        if (event.target === event.currentTarget && layer.source) {
          clearLeavingSource(layer.source.url);
        }
      } : undefined}
    >
      <ProgressiveImage
        source={layer.source}
        handoff={layer.leaving ? undefined : handoff}
        preserveThumbnail={!layer.leaving}
        alt={layer.leaving ? '' : alt}
        className={className}
        fallback={layer.leaving ? null : fallback}
        onError={layer.leaving ? undefined : onError}
      />
    </span>
  ));
}

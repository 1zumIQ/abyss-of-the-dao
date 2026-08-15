'use client';

import { type ReactNode, useEffect, useState } from 'react';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import type { ModalOpeningImage } from '@/modules/catalog/modal/client';
import { ProgressiveImage } from '@/platform/image/client';

/* Mirrors --modal-media-fade-motion in modal.css. */
const PORTRAIT_CROSSFADE_MS = 320;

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
  const [renderedSource, setRenderedSource] = useState(source);
  const [leavingSource, setLeavingSource] = useState<PortraitAsset>();

  if (source?.url !== renderedSource?.url) {
    setLeavingSource(renderedSource);
    setRenderedSource(source);
  }

  useEffect(() => {
    if (!leavingSource) return;
    const leavingUrl = leavingSource.url;
    const timeout = window.setTimeout(() => {
      setLeavingSource((current) => current?.url === leavingUrl ? undefined : current);
    }, PORTRAIT_CROSSFADE_MS);
    return () => window.clearTimeout(timeout);
  }, [leavingSource]);

  const layers = [
    leavingSource ? { source: leavingSource, leaving: true } : undefined,
    { source, leaving: false },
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

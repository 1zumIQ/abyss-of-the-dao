'use client';

import { useCallback, useState } from 'react';
import type {
  PortraitAsset,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import {
  PortraitIndexToggle,
  PortraitVariantToggle,
} from '@/modules/catalog/character/ui';
import {
  ModalPortraitPreview,
  type ModalPortraitPreviewPresentation,
} from './ModalPortraitPreview';

type PortraitGroups = Readonly<Record<PortraitVariant, readonly PortraitAsset[]>>;

type PreviewTarget = {
  kind: 'index' | 'variant';
  variant: PortraitVariant;
  index: number;
};

type ModalPortraitControlsProps = {
  portraitGroups: PortraitGroups;
  activeIndex: number;
  activeVariant: PortraitVariant;
  alternateVariant?: 'female' | 'special';
  isMobileViewport?: boolean;
  onIndexChange?: (index: number) => void;
  onVariantChange?: (variant: PortraitVariant) => void;
};

export function ModalPortraitControls({
  portraitGroups,
  activeIndex,
  activeVariant,
  alternateVariant,
  isMobileViewport = false,
  onIndexChange,
  onVariantChange,
}: ModalPortraitControlsProps) {
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const portraits = portraitGroups[activeVariant];
  const indexOrientation = isMobileViewport && portraits.length > 4
    ? 'vertical'
    : 'horizontal';
  const previewPortraits = previewTarget ? portraitGroups[previewTarget.variant] : portraits;
  const previewPresentation: ModalPortraitPreviewPresentation = previewTarget?.kind === 'variant'
    ? 'stack'
    : indexOrientation === 'vertical' ? 'vertical' : 'strip';

  const previewIndex = useCallback((index: number | null) => {
    setPreviewTarget(index === null ? null : {
      kind: 'index',
      variant: activeVariant,
      index,
    });
  }, [activeVariant]);
  const previewVariant = useCallback((variant: PortraitVariant | null) => {
    setPreviewTarget(variant === null ? null : {
      kind: 'variant',
      variant,
      index: 0,
    });
  }, []);
  const changeVariant = useCallback((variant: PortraitVariant) => {
    setPreviewTarget(null);
    onVariantChange?.(variant);
  }, [onVariantChange]);

  return (
    <>
      <ModalPortraitPreview
        portraits={previewPortraits}
        previewIndex={previewTarget?.index ?? null}
        selectedIndex={previewTarget?.variant === activeVariant ? activeIndex : null}
        allowSingle={previewTarget?.kind === 'variant'}
        presentation={previewPresentation}
      />
      <div className="c-character-modal__portrait-controls">
        {alternateVariant ? (
          <PortraitVariantToggle
            activeVariant={activeVariant}
            alternateVariant={alternateVariant}
            onChange={changeVariant}
            onPreviewVariantChange={previewVariant}
            className="c-character-modal__portrait-variant-switch"
          />
        ) : null}
        {portraits.length > 1 ? (
          <PortraitIndexToggle
            count={portraits.length}
            activeIndex={activeIndex}
            orientation={indexOrientation}
            onChange={onIndexChange}
            onPreviewIndexChange={previewIndex}
            className="c-character-modal__portrait-index-switch"
          />
        ) : null}
      </div>
    </>
  );
}

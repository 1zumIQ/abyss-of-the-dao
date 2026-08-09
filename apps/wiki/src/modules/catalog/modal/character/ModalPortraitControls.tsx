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
import { ModalPortraitPreview } from './ModalPortraitPreview';

type PortraitGroups = Readonly<Record<PortraitVariant, readonly PortraitAsset[]>>;

type ModalPortraitControlsProps = {
  portraitGroups: PortraitGroups;
  activeIndex: number;
  activeVariant: PortraitVariant;
  alternateVariant?: 'female' | 'special';
  onIndexChange?: (index: number) => void;
  onVariantChange?: (variant: PortraitVariant) => void;
};

export function ModalPortraitControls({
  portraitGroups,
  activeIndex,
  activeVariant,
  alternateVariant,
  onIndexChange,
  onVariantChange,
}: ModalPortraitControlsProps) {
  const [previewTarget, setPreviewTarget] = useState<{
    variant: PortraitVariant;
    index: number;
    allowSingle: boolean;
    presentation: 'strip' | 'stack';
  } | null>(null);
  const portraits = portraitGroups[activeVariant];
  const previewPortraits = previewTarget ? portraitGroups[previewTarget.variant] : portraits;

  const previewIndex = useCallback((index: number | null) => {
    setPreviewTarget(index === null ? null : {
      variant: activeVariant,
      index,
      allowSingle: false,
      presentation: 'strip',
    });
  }, [activeVariant]);
  const previewVariant = useCallback((variant: PortraitVariant | null) => {
    setPreviewTarget(variant === null ? null : {
      variant,
      index: 0,
      allowSingle: true,
      presentation: 'stack',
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
        allowSingle={previewTarget?.allowSingle}
        presentation={previewTarget?.presentation}
      />
      <div className="c-character-modal__portrait-controls">
        {alternateVariant ? (
          <PortraitVariantToggle
            activeVariant={activeVariant}
            alternateVariant={alternateVariant}
            onChange={changeVariant}
            onPreviewVariantChange={previewVariant}
          />
        ) : null}
        {portraits.length > 1 ? (
          <PortraitIndexToggle
            count={portraits.length}
            activeIndex={activeIndex}
            onChange={onIndexChange}
            onPreviewIndexChange={previewIndex}
          />
        ) : null}
      </div>
    </>
  );
}

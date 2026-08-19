'use client';

import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import type {
  PortraitAsset,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import {
  PortraitIndexToggle,
  PortraitVariantToggle,
} from '@/modules/catalog/character/ui';
import { afterNextPaint } from '@/modules/catalog/modal/client/after-next-paint';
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

type PreviewState = {
  target: PreviewTarget;
  phase: 'visible' | 'exiting';
};

/** How long a tap-confirmed portrait preview stays visible before auto-dismissing. */
const TAP_PREVIEW_DURATION_MS = 1_100;

type ModalPortraitControlsProps = {
  portraitGroups: PortraitGroups;
  activeIndex: number;
  activeVariant: PortraitVariant;
  alternateVariants?: readonly ('female' | 'special')[];
  alternateVariant?: 'female' | 'special';
  isMobileViewport?: boolean;
  onIndexChange?: (index: number) => void;
  onVariantChange?: (variant: PortraitVariant) => void;
};

export function ModalPortraitControls({
  portraitGroups,
  activeIndex,
  activeVariant,
  alternateVariants,
  alternateVariant,
  isMobileViewport = false,
  onIndexChange,
  onVariantChange,
}: ModalPortraitControlsProps) {
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const tapPreviewTimerRef = useRef<number | null>(null);
  const tapPreviewScheduleCleanupRef = useRef<(() => void) | null>(null);
  const portraits = portraitGroups[activeVariant];
  const availableAlternateVariants = alternateVariants ?? (alternateVariant ? [alternateVariant] : []);
  const vertical = isMobileViewport && portraits.length > 4;

  // An index target is only meaningful for the variant it was set under, so a
  // variant change elsewhere (route navigation) drops it at render time.
  // Variant targets legitimately describe the *next* variant (hover) or the
  // just-committed one (tap confirmation), so they render regardless.
  const effectivePreviewState = (
    previewState
    && (previewState.target.kind === 'variant' || previewState.target.variant === activeVariant)
      ? previewState
      : null
  );
  const effectivePreviewTarget = effectivePreviewState?.target ?? null;

  const previewPortraits = effectivePreviewTarget
    ? portraitGroups[effectivePreviewTarget.variant]
    : portraits;
  const previewPresentation: ModalPortraitPreviewPresentation = effectivePreviewTarget?.kind === 'variant'
    ? 'stack'
    : 'strip';

  const clearTapPreviewTimer = useCallback(() => {
    if (tapPreviewTimerRef.current !== null) {
      window.clearTimeout(tapPreviewTimerRef.current);
      tapPreviewTimerRef.current = null;
    }
  }, []);

  const clearTapPreviewSchedule = useCallback(() => {
    tapPreviewScheduleCleanupRef.current?.();
    tapPreviewScheduleCleanupRef.current = null;
  }, []);

  useEffect(() => () => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

  const showPreview = useCallback((target: PreviewTarget) => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
    setPreviewState({ target, phase: 'visible' });
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

  const exitPreview = useCallback(() => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
    setPreviewState((current) => (
      current && current.phase !== 'exiting'
        ? { ...current, phase: 'exiting' }
        : current
    ));
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

  const completePreviewExit = useCallback(() => {
    setPreviewState((current) => current?.phase === 'exiting' ? null : current);
  }, []);

  const showTapPreview = useCallback((target: PreviewTarget) => {
    showPreview(target);
    tapPreviewTimerRef.current = window.setTimeout(() => {
      tapPreviewTimerRef.current = null;
      exitPreview();
    }, TAP_PREVIEW_DURATION_MS);
  }, [exitPreview, showPreview]);

  const scheduleTapPreview = useCallback((target: PreviewTarget) => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
    // Release stale feedback synchronously, let the urgent portrait selection
    // paint once, then mount only the latest decorative preview as non-urgent
    // work. The paint boundary also remains unchanged for reduced motion.
    setPreviewState(null);
    tapPreviewScheduleCleanupRef.current = afterNextPaint(() => {
      tapPreviewScheduleCleanupRef.current = null;
      startTransition(() => showTapPreview(target));
    });
  }, [clearTapPreviewSchedule, clearTapPreviewTimer, showTapPreview]);

  const previewIndex = useCallback((index: number | null) => {
    if (index === null) {
      exitPreview();
      return;
    }
    showPreview({
      kind: 'index',
      variant: activeVariant,
      index,
    });
  }, [activeVariant, exitPreview, showPreview]);
  const previewVariant = useCallback((variant: PortraitVariant | null) => {
    if (variant === null) {
      exitPreview();
      return;
    }
    showPreview({
      kind: 'variant',
      variant,
      index: 0,
    });
  }, [exitPreview, showPreview]);
  const tapIndex = useCallback((index: number) => {
    if (!isMobileViewport || index === activeIndex) return;
    scheduleTapPreview({ kind: 'index', variant: activeVariant, index });
  }, [activeIndex, activeVariant, isMobileViewport, scheduleTapPreview]);
  const tapVariant = useCallback((variant: PortraitVariant) => {
    if (!isMobileViewport) return;
    scheduleTapPreview({ kind: 'variant', variant, index: 0 });
  }, [isMobileViewport, scheduleTapPreview]);
  const changeVariant = useCallback((variant: PortraitVariant) => {
    onVariantChange?.(variant);
  }, [onVariantChange]);

  return (
    <>
      <ModalPortraitPreview
        portraits={previewPortraits}
        previewIndex={effectivePreviewTarget?.index ?? null}
        selectedIndex={effectivePreviewTarget?.variant === activeVariant ? activeIndex : null}
        allowSingle={effectivePreviewTarget?.kind === 'variant'}
        presentation={previewPresentation}
        vertical={vertical && effectivePreviewTarget?.kind === 'index'}
        state={effectivePreviewState?.phase}
        onExitComplete={completePreviewExit}
      />
      <div className="c-character-modal__portrait-controls">
        {availableAlternateVariants.map((availableAlternateVariant) => (
          <PortraitVariantToggle
            key={availableAlternateVariant}
            activeVariant={activeVariant}
            alternateVariant={availableAlternateVariant}
            onChange={changeVariant}
            onPreviewVariantChange={previewVariant}
            onTapVariantChange={tapVariant}
            className="c-character-modal__portrait-variant-switch"
          />
        ))}
        {portraits.length > 1 ? (
          <PortraitIndexToggle
            count={portraits.length}
            activeIndex={activeIndex}
            vertical={vertical}
            onChange={onIndexChange}
            onPreviewIndexChange={previewIndex}
            onTapIndexChange={tapIndex}
            className="c-character-modal__portrait-index-switch"
          />
        ) : null}
      </div>
    </>
  );
}

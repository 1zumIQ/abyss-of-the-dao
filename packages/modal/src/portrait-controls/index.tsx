'use client';

import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';

import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type {
  ModalMediaControls,
  ModalMediaGroup,
  ModalMediaImage,
} from '@daoyuan/modal/media';

import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import {
  ModalPortraitPreview,
  type ModalPortraitPreviewRenderRequest,
} from './modal-portrait-preview';
import {
  type CharacterModalImageGroupId,
  PortraitIndexSwitch,
  PortraitVariantSwitch,
} from './portrait-switch';

export type CharacterThemeModalImage = ModalMediaImage & Readonly<{
  theme: string;
}>;

const CHARACTER_GROUP_LABELS: Readonly<Record<CharacterModalImageGroupId, 'defaultGroup' | 'femaleGroup' | 'specialGroup'>> = {
  male: 'defaultGroup',
  female: 'femaleGroup',
  special: 'specialGroup',
};

/**
 * Projects the current image contract into the three modal presentation
 * variants. Only exact `female` and `special` themes leave the default group.
 */
export function projectCharacterModalImageGroups<Image extends CharacterThemeModalImage>(
  images: readonly Image[],
  locale: Locale = 'en',
): readonly ModalMediaGroup<Image>[] {
  const grouped: Record<CharacterModalImageGroupId, Image[]> = {
    male: [],
    female: [],
    special: [],
  };
  for (const image of images) {
    const groupId = image.theme === 'female' || image.theme === 'special'
      ? image.theme
      : 'male';
    grouped[groupId].push(image);
  }
  return (Object.keys(grouped) as CharacterModalImageGroupId[])
    .filter((groupId) => grouped[groupId].length > 0)
    .map((groupId) => ({
      id: groupId,
      label: translate(modalMessages, locale, CHARACTER_GROUP_LABELS[groupId]),
      images: grouped[groupId],
    }));
}

/** Preserves source order in the single image group used by lore/worldbooks. */
export function projectDefaultModalImageGroups<Image extends ModalMediaImage>(
  images: readonly Image[],
  locale: Locale = 'en',
): readonly ModalMediaGroup<Image>[] {
  return images.length > 0
    ? [{ id: 'default', label: translate(modalMessages, locale, 'image'), images }]
    : [];
}

type PreviewTarget = {
  kind: 'index' | 'variant';
  groupId: string;
  index: number;
};

type PreviewState = {
  target: PreviewTarget;
  phase: 'visible' | 'exiting';
};

/** How long tap-confirmed preview feedback remains visible. */
const TAP_PREVIEW_DURATION_MS = 1_100;

export type ModalPortraitControlsProps<Image extends ModalMediaImage> = {
  controls: ModalMediaControls<Image>;
  isMobileViewport?: boolean;
  renderPreviewImage(request: ModalPortraitPreviewRenderRequest<Image>): ReactNode;
};

function isCharacterGroupId(groupId: string): groupId is CharacterModalImageGroupId {
  return groupId === 'male' || groupId === 'female' || groupId === 'special';
}

/**
 * Shared portrait controls over ModalMedia's single selection owner. Local
 * state is intentionally limited to transient hover/tap preview feedback.
 */
export function ModalPortraitControls<Image extends ModalMediaImage>({
  controls,
  isMobileViewport = false,
  renderPreviewImage,
}: ModalPortraitControlsProps<Image>) {
  const t = useTranslations(modalMessages);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const tapPreviewTimerRef = useRef<number | null>(null);
  const tapPreviewScheduleCleanupRef = useRef<(() => void) | null>(null);
  const activeGroup = controls.groups.find((group) => group.id === controls.activeGroupId)
    ?? controls.groups[0];
  const images = activeGroup?.images ?? [];
  const characterGroupIds = controls.groups
    .map((group) => group.id)
    .filter(isCharacterGroupId);
  const characterMode = characterGroupIds.length > 0;
  const baseCharacterGroupId: CharacterModalImageGroupId | undefined = characterGroupIds.includes('male')
    ? 'male'
    : characterGroupIds[0];
  const activeCharacterGroupId = activeGroup && isCharacterGroupId(activeGroup.id)
    ? activeGroup.id
    : null;
  const alternateCharacterGroupIds = baseCharacterGroupId
    ? characterGroupIds.filter((groupId): groupId is 'female' | 'special' => (
        groupId !== baseCharacterGroupId
        && (groupId === 'female' || groupId === 'special')
      ))
    : [];
  const hasVariantSwitch = (
    activeCharacterGroupId !== null
    && baseCharacterGroupId !== undefined
    && alternateCharacterGroupIds.length > 0
  );
  const hasIndexSwitch = images.length > 1;
  const vertical = isMobileViewport && images.length > 4;

  const effectivePreviewState = (
    previewState
    && (
      previewState.target.kind === 'variant'
      || previewState.target.groupId === activeGroup?.id
    )
      ? previewState
      : null
  );
  const effectivePreviewTarget = effectivePreviewState?.target ?? null;
  const previewGroup = effectivePreviewTarget
    ? controls.groups.find((group) => group.id === effectivePreviewTarget.groupId)
    : activeGroup;
  const previewImages = previewGroup?.images ?? images;
  const previewPresentation = effectivePreviewTarget?.kind === 'variant'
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
    if (!activeGroup) return;
    showPreview({ kind: 'index', groupId: activeGroup.id, index });
  }, [activeGroup, exitPreview, showPreview]);

  const previewVariant = useCallback((groupId: CharacterModalImageGroupId | null) => {
    if (groupId === null) {
      exitPreview();
      return;
    }
    showPreview({ kind: 'variant', groupId, index: 0 });
  }, [exitPreview, showPreview]);

  const tapIndex = useCallback((index: number) => {
    if (!isMobileViewport || index === controls.activeIndex || !activeGroup) return;
    scheduleTapPreview({ kind: 'index', groupId: activeGroup.id, index });
  }, [activeGroup, controls.activeIndex, isMobileViewport, scheduleTapPreview]);

  const tapVariant = useCallback((groupId: CharacterModalImageGroupId) => {
    if (!isMobileViewport) return;
    scheduleTapPreview({ kind: 'variant', groupId, index: 0 });
  }, [isMobileViewport, scheduleTapPreview]);

  if (!activeGroup || (!hasVariantSwitch && !hasIndexSwitch)) return null;

  return (
    <>
      <ModalPortraitPreview
        images={previewImages}
        previewIndex={effectivePreviewTarget?.index ?? null}
        selectedIndex={effectivePreviewTarget?.groupId === activeGroup.id
          ? controls.activeIndex
          : null}
        renderImage={renderPreviewImage}
        allowSingle={effectivePreviewTarget?.kind === 'variant'}
        presentation={previewPresentation}
        vertical={vertical && effectivePreviewTarget?.kind === 'index'}
        state={effectivePreviewState?.phase}
        onExitComplete={completePreviewExit}
      />
      <div className="c-modal-portrait-controls">
        {hasVariantSwitch
          ? alternateCharacterGroupIds.map((alternateGroupId) => (
              <PortraitVariantSwitch
                key={alternateGroupId}
                baseGroupId={baseCharacterGroupId}
                activeGroupId={activeCharacterGroupId}
                alternateGroupId={alternateGroupId}
                onChange={(groupId) => controls.select(groupId, 0)}
                onPreviewGroupChange={previewVariant}
                onTapGroupChange={tapVariant}
              />
            ))
          : null}
        {hasIndexSwitch ? (
          <PortraitIndexSwitch
            count={images.length}
            activeIndex={controls.activeIndex}
            imageNoun={characterMode ? t('portrait') : t('image')}
            vertical={vertical}
            onChange={controls.selectIndex}
            onPreviewIndexChange={previewIndex}
            onTapIndexChange={tapIndex}
          />
        ) : null}
      </div>
    </>
  );
}

export type { ModalPortraitPreviewRenderRequest } from './modal-portrait-preview';

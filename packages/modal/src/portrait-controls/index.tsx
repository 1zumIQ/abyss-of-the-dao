'use client';

import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';

import React, {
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

/** Themes the variant groups already present; every other theme is the author's own word. */
const PRESENTED_THEMES: ReadonlySet<string> = new Set(['default', 'female', 'special']);

/**
 * The theme to show beside an image. `theme` is an open value: Workshop
 * authors and the builtin image index name their own, so the controls show it
 * as written and never map it onto the variant names.
 */
export function modalImageThemeLabel(image: ModalMediaImage): string | undefined {
  const theme = (image as Partial<CharacterThemeModalImage>).theme;
  return typeof theme === 'string' && theme.length > 0 && !PRESENTED_THEMES.has(theme) ? theme : undefined;
}

/**
 * Projects the current image contract into the three modal presentation
 * variants. Only exact `female` and `special` themes leave the default group;
 * an image keeps its own theme inside its group.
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

/** How long tap-confirmed preview feedback remains visible. */
const TAP_PREVIEW_DURATION_MS = 1_100;

function transitionPreview(update: () => void) {
  if (
    typeof document.startViewTransition !== 'function'
    || !CSS.supports('view-transition-class', 'modal-portrait-preview')
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update();
    return;
  }
  startTransition(() => {
    React.addTransitionType('modal-portrait-preview');
    update();
  });
}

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
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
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

  const effectivePreviewTarget = (
    previewTarget
    && (
      previewTarget.kind === 'variant'
      || previewTarget.groupId === activeGroup?.id
    )
      ? previewTarget
      : null
  );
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
    const update = () => setPreviewTarget(target);
    // Preserve each card's motion while moving through the same rail. A new
    // snapshot of the whole rail would replace that motion with a crossfade.
    if (previewTarget?.kind === target.kind && previewTarget.groupId === target.groupId) {
      update();
    } else {
      transitionPreview(update);
    }
  }, [clearTapPreviewSchedule, clearTapPreviewTimer, previewTarget]);

  const exitPreview = useCallback(() => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
    transitionPreview(() => setPreviewTarget(null));
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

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
    tapPreviewScheduleCleanupRef.current = afterNextPaint(() => {
      tapPreviewScheduleCleanupRef.current = null;
      showTapPreview(target);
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
        presentation={previewPresentation}
        vertical={vertical && effectivePreviewTarget?.kind === 'index'}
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
            imageLabels={images.map(modalImageThemeLabel)}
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

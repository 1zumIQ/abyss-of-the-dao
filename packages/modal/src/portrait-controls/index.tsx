'use client';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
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

type PreviewLayer = PreviewTarget & { visible: boolean };

function previewKey(target: PreviewTarget): string {
  return `${target.kind}:${target.groupId}`;
}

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
 * Shared portrait controls over ModalMedia's single selection owner, laid out
 * in its control row; a single image has none. Local
 * state is intentionally limited to transient hover/tap preview feedback.
 */
export function ModalPortraitControls<Image extends ModalMediaImage>({
  controls,
  isMobileViewport = false,
  renderPreviewImage,
}: ModalPortraitControlsProps<Image>) {
  const t = useTranslations(modalMessages);
  const [{ current: previewTarget, leaving }, setPreviews] = useState<{
    current: PreviewLayer | null;
    leaving: PreviewLayer | null;
  }>({ current: null, leaving: null });
  const leavingRef = useRef<HTMLDivElement>(null);
  const tapPreviewTimer = useTimerSlot();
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
  /** On a phone, more images than a row holds turn the numbers and their previews vertical. */
  const isVertical = (count: number) => isMobileViewport && count > 4;

  useLayoutEffect(() => {
    if (!leaving) return;
    const animations = leavingRef.current?.getAnimations?.() ?? [];
    fork(Effect.forEach(
      animations,
      // A cancelled or failed leave animation still ends the leave.
      (animation) => Effect.ignore(awaitPort(animation.finished)),
      { concurrency: 'unbounded', discard: true },
    ).pipe(Effect.andThen(Effect.sync(() => {
      setPreviews((state) => state.leaving === leaving ? { ...state, leaving: null } : state);
    }))));
  }, [leaving]);

  const clearTapPreviewTimer = useCallback(() => {
    tapPreviewTimer.clear();
  }, [tapPreviewTimer]);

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
    setPreviews(({ current, leaving }) => ({
      current: { ...target, visible: true },
      leaving: current && previewKey(current) !== previewKey(target) ? current : leaving,
    }));
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

  const exitPreview = useCallback(() => {
    clearTapPreviewSchedule();
    clearTapPreviewTimer();
    // Keep the last rail mounted so CSS can fade it out without capturing the
    // document while the main image and modal geometry are still animating.
    setPreviews((state) => state.current?.visible
      ? { ...state, current: { ...state.current, visible: false } }
      : state);
  }, [clearTapPreviewSchedule, clearTapPreviewTimer]);

  const showTapPreview = useCallback((target: PreviewTarget) => {
    showPreview(target);
    tapPreviewTimer.arm(TAP_PREVIEW_DURATION_MS, exitPreview);
  }, [exitPreview, showPreview, tapPreviewTimer]);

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
      {[leaving, previewTarget].map((target) => {
        if (!target) return null;
        const outgoing = target === leaving;
        const group = controls.groups.find((group) => group.id === target.groupId);
        if (!group) return null;
        const active = target.groupId === activeGroup.id;
        return (
          <ModalPortraitPreview
            key={previewKey(target)}
            previewRef={outgoing ? leavingRef : undefined}
            images={group.images}
            previewIndex={target.index}
            deferPreviews={controls.deferPreviews}
            visible={!outgoing && target.visible && (target.kind === 'variant' || active)}
            selectedIndex={active ? controls.activeIndex : null}
            renderImage={renderPreviewImage}
            presentation={target.kind === 'variant' ? 'stack' : 'strip'}
            vertical={target.kind === 'index' && isVertical(group.images.length)}
          />
        );
      })}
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
          vertical={isVertical(images.length)}
          onChange={controls.selectIndex}
          onPreviewIndexChange={previewIndex}
          onTapIndexChange={tapIndex}
        />
      ) : null}
    </>
  );
}

export type { ModalPortraitPreviewRenderRequest } from './modal-portrait-preview';

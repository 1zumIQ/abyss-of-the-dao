'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';

import { useRef, type CSSProperties, type PointerEvent, type RefObject } from 'react';

import { usePortraitIndexRail } from './use-index-rail';
import {
  portraitSwitchThumbTransform,
  usePortraitSwitchDrag,
} from './use-portrait-switch-drag';

const SEGMENT_SELECTOR = '.c-modal-portrait-switch__button';
const STEP_SELECTOR = '.c-modal-portrait-switch__step';

function StepIcon({ direction }: { direction: -1 | 1 }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <path
        d={direction < 0 ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.5"
      />
    </svg>
  );
}

function usePreviewHover<Value>(onPreviewChange: (value: Value | null) => void) {
  return {
    enter(event: PointerEvent<HTMLElement>, value: Value) {
      if (event.pointerType !== 'mouse') return;
      onPreviewChange(value);
    },
    leave(event: PointerEvent<HTMLElement>) {
      if (event.pointerType !== 'mouse') return;
      onPreviewChange(null);
    },
  };
}

type PortraitIndexSwitchProps = {
  count: number;
  activeIndex: number;
  imageNoun: string;
  /** What to add to an image's tooltip, by index: its theme when the author named one. */
  imageLabels?: readonly (string | undefined)[];
  onChange(index: number): void;
  onPreviewIndexChange(index: number | null): void;
  onTapIndexChange(index: number): void;
  vertical?: boolean;
};

export function PortraitIndexSwitch({
  count,
  activeIndex,
  imageNoun,
  imageLabels,
  onChange,
  onPreviewIndexChange,
  onTapIndexChange,
  vertical = false,
}: PortraitIndexSwitchProps) {
  const t = useTranslations(modalMessages);
  const hover = usePreviewHover(onPreviewIndexChange);
  const { rootRef, isDragging, dragOffsetPx } = usePortraitSwitchDrag({
    segmentSelector: SEGMENT_SELECTOR,
    ignoreSelector: STEP_SELECTOR,
    count,
    activeIndex,
    onIndexChange: onChange,
    onPreviewIndexChange,
    vertical,
  });
  const railRef = useRef<HTMLDivElement>(null);
  const rail = usePortraitIndexRail({
    rootRef,
    railRef,
    segmentSelector: SEGMENT_SELECTOR,
    count,
    activeIndex,
    vertical,
  });

  if (count < 2) return null;

  const renderStep = (direction: -1 | 1) => {
    const label = t(direction < 0 ? 'showEarlierNumbers' : 'showLaterNumbers');
    const atEdge = direction < 0 ? rail.edges.atStart : rail.edges.atEnd;
    return (
      <button
        type="button"
        className="c-modal-portrait-switch__step"
        aria-label={label}
        aria-disabled={atEdge || undefined}
        title={label}
        onPointerEnter={hover.leave}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (!atEdge) rail.page(direction);
        }}
      >
        <StepIcon direction={direction} />
      </button>
    );
  };

  return (
    <div
      ref={rootRef as RefObject<HTMLDivElement>}
      className={[
        'c-modal-portrait-switch',
        'c-modal-portrait-switch--indices',
        vertical ? 'c-modal-portrait-switch--vertical' : undefined,
        rail.scrollable ? 'c-modal-portrait-switch--scrollable' : undefined,
        isDragging ? 'c-modal-portrait-switch--dragging' : undefined,
        'c-modal-portrait-controls__index-switch',
      ].filter(Boolean).join(' ')}
      style={vertical
        ? { '--portrait-switch-segment-count': count } as CSSProperties
        : undefined}
      role="group"
      aria-label={t('switchImage', { kind: imageNoun })}
      onPointerLeave={hover.leave}
    >
      {rail.scrollable ? renderStep(-1) : null}
      <div
        ref={railRef}
        className="c-modal-portrait-switch__rail"
        onScroll={rail.scrollable ? rail.syncEdges : undefined}
      >
        <span
          className="c-modal-portrait-switch__thumb"
          aria-hidden="true"
          style={vertical
            ? {
                '--portrait-switch-active-index': activeIndex,
                '--portrait-switch-drag-offset': `${dragOffsetPx}px`,
              } as CSSProperties
            : { transform: portraitSwitchThumbTransform(activeIndex, dragOffsetPx) }}
        />
        {Array.from({ length: count }, (_, index) => {
          const name = t('numberedImage', { kind: imageNoun, index: index + 1 });
          const label = imageLabels?.[index];
          return (
          <button
            key={index}
            type="button"
            className="c-modal-portrait-switch__button"
            data-active={index === activeIndex ? 'true' : undefined}
            data-theme-label={label}
            aria-pressed={index === activeIndex}
            aria-label={name}
            title={label ? `${name} · ${label}` : name}
            onPointerEnter={(event) => hover.enter(event, index)}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.stopPropagation();
              onChange(index);
              onTapIndexChange(index);
            }}
          >
            {index + 1}
          </button>
          );
        })}
      </div>
      {rail.scrollable ? renderStep(1) : null}
    </div>
  );
}

export type CharacterModalImageGroupId = 'male' | 'female' | 'special';

type PortraitVariantSwitchProps = {
  baseGroupId: CharacterModalImageGroupId;
  activeGroupId: CharacterModalImageGroupId;
  alternateGroupId: 'female' | 'special';
  onChange(groupId: CharacterModalImageGroupId): void;
  onPreviewGroupChange(groupId: CharacterModalImageGroupId | null): void;
  onTapGroupChange(groupId: CharacterModalImageGroupId): void;
};

const ALTERNATE_OPTIONS = {
  female: {
    defaultSymbol: '♂',
    symbol: '♀',
    switchTitle: 'switchFemale',
    activeTitle: 'switchMale',
    ariaLabel: 'useFemale',
  },
  special: {
    defaultSymbol: '♀',
    symbol: '♥',
    switchTitle: 'switchSpecial',
    activeTitle: 'switchDefault',
    ariaLabel: 'useSpecial',
  },
} as const;

export function PortraitVariantSwitch({
  baseGroupId,
  activeGroupId,
  alternateGroupId,
  onChange,
  onPreviewGroupChange,
  onTapGroupChange,
}: PortraitVariantSwitchProps) {
  const t = useTranslations(modalMessages);
  const hover = usePreviewHover(onPreviewGroupChange);
  const alternate = ALTERNATE_OPTIONS[alternateGroupId];
  const isAlternateActive = activeGroupId === alternateGroupId;
  const nextGroupId = isAlternateActive ? baseGroupId : alternateGroupId;
  const title = t(isAlternateActive ? alternate.activeTitle : alternate.switchTitle);
  const options: Array<{ groupId: CharacterModalImageGroupId; symbol: string }> = [
    { groupId: baseGroupId, symbol: alternate.defaultSymbol },
    { groupId: alternateGroupId, symbol: alternate.symbol },
  ];
  const activeIndex = isAlternateActive ? 1 : 0;
  const { rootRef, isDragging, dragOffsetPx } = usePortraitSwitchDrag({
    segmentSelector: SEGMENT_SELECTOR,
    count: options.length,
    activeIndex,
    onIndexChange: (index) => {
      const target = options[index];
      if (target && target.groupId !== activeGroupId) onChange(target.groupId);
    },
    onPreviewIndexChange: (index) => {
      onPreviewGroupChange(index === null ? null : (options[index]?.groupId ?? null));
    },
  });

  return (
    <button
      ref={rootRef as RefObject<HTMLButtonElement>}
      type="button"
      className={[
        'c-modal-portrait-switch',
        isDragging ? 'c-modal-portrait-switch--dragging' : undefined,
        'c-modal-portrait-controls__variant-switch',
      ].filter(Boolean).join(' ')}
      role="switch"
      aria-label={t(alternate.ariaLabel)}
      aria-checked={isAlternateActive}
      title={title}
      onPointerEnter={(event) => hover.enter(event, nextGroupId)}
      onPointerLeave={hover.leave}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onChange(nextGroupId);
        onTapGroupChange(nextGroupId);
      }}
    >
      <span
        className="c-modal-portrait-switch__thumb"
        aria-hidden="true"
        style={{ transform: portraitSwitchThumbTransform(activeIndex, dragOffsetPx) }}
      />
      {options.map((option, index) => (
        <span
          key={option.groupId}
          className="c-modal-portrait-switch__button"
          data-active={index === activeIndex ? 'true' : undefined}
          aria-hidden="true"
        >
          {option.symbol}
        </span>
      ))}
    </button>
  );
}

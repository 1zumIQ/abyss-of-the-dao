'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { PortraitVariant } from '@daoyuan/content/character/domain';
import {
  portraitSwitchThumbTransform,
  usePortraitSwitchDrag,
} from '@daoyuan/content/modal/portrait-controls/drag';

type PortraitVariantToggleProps = {
  activeVariant: PortraitVariant;
  onChange?: (variant: PortraitVariant) => void;
  onPreviewVariantChange?: (variant: PortraitVariant | null) => void;
  /** Fired on a click/tap, alongside `onChange`; drag commits only call `onChange`. */
  onTapVariantChange?: (variant: PortraitVariant) => void;
  className?: string;
  alternateVariant?: 'female' | 'special';
};

const ALTERNATE_OPTIONS = {
  female: {
    defaultSymbol: '♂',
    symbol: '♀',
    switchTitle: 'switchToFemalePortrait',
    activeTitle: 'switchToMalePortrait',
    ariaLabel: 'useFemalePortrait',
  },
  special: {
    defaultSymbol: '♀',
    symbol: '♥',
    switchTitle: 'switchToSpecialPortrait',
    activeTitle: 'switchToDefaultPortrait',
    ariaLabel: 'useSpecialPortrait',
  },
} as const;

export function PortraitVariantToggle({
  activeVariant,
  onChange,
  onPreviewVariantChange,
  onTapVariantChange,
  className,
  alternateVariant = 'female',
}: PortraitVariantToggleProps) {
  const t = useTranslations(messages);
  const alternate = ALTERNATE_OPTIONS[alternateVariant];
  const isAlternateActive = activeVariant === alternateVariant;
  const nextVariant: PortraitVariant = isAlternateActive ? 'male' : alternateVariant;
  const title = t(isAlternateActive ? alternate.activeTitle : alternate.switchTitle);
  const options: Array<{ variant: PortraitVariant; symbol: string }> = [
    { variant: 'male', symbol: alternate.defaultSymbol },
    { variant: alternateVariant, symbol: alternate.symbol },
  ];
  const activeIndex = isAlternateActive ? 1 : 0;
  const { rootRef, isDragging, dragOffsetPx } = usePortraitSwitchDrag({
    segmentSelector: '.c-portrait-switch__button',
    count: options.length,
    activeIndex,
    onIndexChange: (index) => {
      const target = options[index];
      if (target && target.variant !== activeVariant) onChange?.(target.variant);
    },
    onPreviewIndexChange: (index) => {
      onPreviewVariantChange?.(index === null ? null : (options[index]?.variant ?? null));
    },
  });

  return (
    <button
      ref={rootRef as React.RefObject<HTMLButtonElement>}
      type="button"
      className={[
        'c-portrait-switch',
        isDragging ? 'c-portrait-switch--dragging' : undefined,
        className,
      ].filter(Boolean).join(' ')}
      role="switch"
      aria-label={t(alternate.ariaLabel)}
      aria-checked={isAlternateActive}
      title={title}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onPreviewVariantChange?.(nextVariant);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') onPreviewVariantChange?.(null);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onChange?.(nextVariant);
        onTapVariantChange?.(nextVariant);
      }}
    >
      <span
        className="c-portrait-switch__thumb"
        aria-hidden="true"
        style={{ transform: portraitSwitchThumbTransform(activeIndex, dragOffsetPx) }}
      />
      {options.map((option, index) => (
        <span
          key={option.variant}
          className="c-portrait-switch__button"
          data-active={index === activeIndex ? 'true' : undefined}
          aria-hidden="true"
        >
          {option.symbol}
        </span>
      ))}
    </button>
  );
}

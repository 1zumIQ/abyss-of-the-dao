'use client';

import type { CSSProperties } from 'react';

import {
  portraitSwitchThumbTransform,
  usePortraitSwitchDrag,
} from './usePortraitSwitchDrag';

type PortraitIndexToggleProps = {
  count: number;
  activeIndex: number;
  onChange?: (index: number) => void;
  onPreviewIndexChange?: (index: number | null) => void;
  vertical?: boolean;
  className?: string;
};

export function PortraitIndexToggle({
  count,
  activeIndex,
  onChange,
  onPreviewIndexChange,
  vertical = false,
  className,
}: PortraitIndexToggleProps) {
  const { rootRef, isDragging, dragOffsetPx } = usePortraitSwitchDrag({
    count,
    activeIndex,
    onIndexChange: onChange,
    onPreviewIndexChange,
    vertical,
  });

  if (count < 2) return null;

  return (
    <div
      ref={rootRef as React.RefObject<HTMLDivElement>}
      className={[
        'c-portrait-switch',
        'c-portrait-switch--indices',
        vertical ? 'c-portrait-switch--vertical' : undefined,
        isDragging ? 'c-portrait-switch--dragging' : undefined,
        className,
      ].filter(Boolean).join(' ')}
      style={vertical
        ? { '--portrait-switch-segment-count': count } as CSSProperties
        : undefined}
      role="group"
      aria-label="切换立绘"
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') onPreviewIndexChange?.(null);
      }}
    >
      <span
        className="c-portrait-switch__thumb"
        aria-hidden="true"
        style={{ transform: portraitSwitchThumbTransform(activeIndex, dragOffsetPx, vertical) }}
      />
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          className="c-portrait-switch__button"
          data-active={index === activeIndex ? 'true' : undefined}
          aria-pressed={index === activeIndex}
          aria-label={`第 ${index + 1} 张立绘`}
          title={`第 ${index + 1} 张立绘`}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') onPreviewIndexChange?.(index);
          }}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onChange?.(index);
          }}
        >
          {index + 1}
        </button>
      ))}
    </div>
  );
}

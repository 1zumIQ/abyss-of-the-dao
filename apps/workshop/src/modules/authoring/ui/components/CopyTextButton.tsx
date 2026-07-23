'use client';

import { Button } from '@daoyuan/ui/button';
import { type ComponentProps, useEffect, useRef, useState } from 'react';

export interface CopyTextButtonProps
  extends Pick<ComponentProps<typeof Button>, 'className' | 'size' | 'variant'> {
  label: string;
  value: string;
}

/** Compact copy control with transient success feedback. */
export function CopyTextButton({
  className,
  label,
  size = 'icon-sm',
  value,
  variant = 'ghost',
}: CopyTextButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      // 剪贴板不可用（非安全上下文等）时保持原样，邻近文本仍可直接选择复制。
    }
  };

  const accessibleLabel = copied ? '已复制' : label;

  return (
    <Button
      type="button"
      className={className}
      size={size}
      variant={variant}
      aria-label={accessibleLabel}
      title={accessibleLabel}
      onClick={() => void copy()}
    >
      {copied ? (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 8.5 6.5 12 13 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="5"
            y="5"
            width="9"
            height="9"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      )}
    </Button>
  );
}

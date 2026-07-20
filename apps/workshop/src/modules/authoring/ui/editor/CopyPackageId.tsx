'use client';

import { useEffect, useRef, useState } from 'react';

export interface CopyPackageIdProps {
  packageId: string;
}

/** Monospace package id with a copy-to-clipboard button. */
export function CopyPackageId({ packageId }: CopyPackageIdProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(packageId);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      // 剪贴板不可用（非安全上下文等）时保持原样，packageId 本身可直接选择复制。
    }
  };

  return (
    <p className="c-ed-heading__id">
      <code className="c-mono c-truncate" title={packageId}>{packageId}</code>
      <button
        type="button"
        className="c-ed-copy"
        aria-label={copied ? '已复制' : '复制技术名称'}
        title={copied ? '已复制' : '复制技术名称'}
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
      </button>
    </p>
  );
}

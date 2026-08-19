'use client';

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export function ReviewIdentifier({
  className,
  value,
}: Readonly<{
  className?: string;
  value: string;
}>) {
  const contentId = useId();
  const measureRef = useRef<HTMLSpanElement>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const measureElement = measureRef.current;
    if (!measureElement || typeof ResizeObserver === 'undefined') return undefined;

    const measure = () => {
      const overflowed = measureElement.scrollWidth > measureElement.clientWidth + 1;
      setCanExpand(overflowed);
      if (!overflowed) setExpanded(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(measureElement);
    return () => observer.disconnect();
  }, [value]);

  return (
    <span
      className={className === undefined
        ? 'c-review-identifier'
        : `c-review-identifier ${className}`}
      data-expandable={canExpand || undefined}
      data-expanded={expanded || undefined}
    >
      <code
        className="c-mono c-review-identifier__value"
        id={contentId}
        title={value}
      >
        {value}
      </code>
      {canExpand ? (
        <button
          aria-controls={contentId}
          aria-expanded={expanded}
          aria-label={expanded ? '收起完整标识符' : '展开完整标识符'}
          className="c-review-identifier__toggle"
          onClick={() => setExpanded((current) => !current)}
          type="button"
        >
          <span aria-hidden="true">▸</span>
        </button>
      ) : null}
      <span
        aria-hidden="true"
        className="c-mono c-review-identifier__measure"
        ref={measureRef}
      >
        {value}
      </span>
    </span>
  );
}

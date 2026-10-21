'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export function ExpandableIdentifier({
  className,
  value,
}: Readonly<{
  className?: string;
  value: string;
}>) {
  const translateCopy = useTranslations(messages);
  const contentId = useId();
  const measureRef = useRef<HTMLSpanElement>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const measureElement = measureRef.current;
    if (!measureElement || typeof ResizeObserver === 'undefined') return undefined;

    const measure = () => {
      const overflowed = measureElement.scrollWidth > measureElement.clientWidth;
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
          aria-label={expanded ? translateCopy("reviewidentifier.collapseFullIdentifier") : translateCopy("reviewidentifier.expandFullIdentifier")}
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

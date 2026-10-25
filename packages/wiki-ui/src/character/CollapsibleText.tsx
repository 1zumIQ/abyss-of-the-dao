'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from 'react';
import { SearchHighlightedText } from '@daoyuan/wiki-ui/search/SearchHighlight';

const OVERFLOW_TOLERANCE_PX = 1;

type CollapsibleTextStyle = CSSProperties & {
  '--collapsible-text-lines': number;
};

interface CollapsibleTextProps {
  text: string;
  collapsedLines?: number;
  expandLabel?: string;
  collapseLabel?: string;
}

function resolveLineHeight(element: HTMLElement): number {
  const styles = getComputedStyle(element);
  const fontSize = Number.parseFloat(styles.fontSize) || 16;
  const parsedLineHeight = Number.parseFloat(styles.lineHeight);

  if (!Number.isFinite(parsedLineHeight)) return fontSize * 1.2;
  if (styles.lineHeight.endsWith('px')) return parsedLineHeight;
  return parsedLineHeight * fontSize;
}

export function CollapsibleText({
  text,
  collapsedLines = 2,
  expandLabel: providedExpandLabel,
  collapseLabel: providedCollapseLabel,
}: CollapsibleTextProps) {
  const t = useTranslations(messages);
  const collapseLabel = providedCollapseLabel ?? t('collapse');
  const expandLabel = providedExpandLabel ?? t('expand');
  const [isExpanded, setIsExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const measurementRef = useRef<HTMLSpanElement>(null);
  const valueId = useId();
  const style: CollapsibleTextStyle = {
    '--collapsible-text-lines': collapsedLines,
  };

  useLayoutEffect(() => {
    const measurement = measurementRef.current;
    if (!measurement) return undefined;
    let isActive = true;

    const measureOverflow = () => {
      if (!isActive) return;
      const collapsedHeight = resolveLineHeight(measurement) * collapsedLines;
      const nextIsOverflowing = measurement.scrollHeight > collapsedHeight + OVERFLOW_TOLERANCE_PX;
      setIsOverflowing((current) => (
        current === nextIsOverflowing ? current : nextIsOverflowing
      ));
    };

    measureOverflow();
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measureOverflow);
    resizeObserver?.observe(measurement);
    window.addEventListener('resize', measureOverflow);

    return () => {
      isActive = false;
      resizeObserver?.disconnect();
      window.removeEventListener('resize', measureOverflow);
    };
  }, [collapsedLines, text]);

  return (
    <span
      className="c-collapsible-text"
      data-overflowing={isOverflowing ? 'true' : 'false'}
      data-expanded={isExpanded ? 'true' : 'false'}
      style={style}
    >
      <span
        id={valueId}
        className="c-collapsible-text__value"
        data-expanded={isExpanded ? 'true' : 'false'}
      >
        <SearchHighlightedText text={text} />
      </span>
      <span
        ref={measurementRef}
        className="c-collapsible-text__measurement"
        aria-hidden="true"
      >
        {text}
      </span>
      {isOverflowing ? (
        <button
          type="button"
          className="c-collapsible-text__toggle"
          aria-controls={valueId}
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          {isExpanded ? collapseLabel : expandLabel}
        </button>
      ) : null}
    </span>
  );
}

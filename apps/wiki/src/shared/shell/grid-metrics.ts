'use client';

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';

export function getRootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

function parseCssLength(value: string, fallbackPx: number): number {
  const trimmed = value.trim();
  if (!trimmed) return fallbackPx;

  if (trimmed.endsWith('rem')) {
    return (Number.parseFloat(trimmed) || 0) * getRootFontSize() || fallbackPx;
  }

  if (trimmed.endsWith('px')) {
    return Number.parseFloat(trimmed) || fallbackPx;
  }

  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallbackPx;
}

export function readCssLength(style: CSSStyleDeclaration, property: string, fallbackRem: number): number {
  return parseCssLength(style.getPropertyValue(property), fallbackRem * getRootFontSize());
}

export function chunkRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  const safeColumns = Math.max(1, columns);

  for (let index = 0; index < items.length; index += safeColumns) {
    rows.push(items.slice(index, index + safeColumns));
  }

  return rows;
}

export type GridMetrics = {
  columns: number;
  gapPx: number;
  rowHeightPx: number;
  scrollMargin: number;
};

export const GRID_METRIC_DELTA = 0.5;
export function gridMetricsChanged(current: GridMetrics, next: GridMetrics): boolean {
  return current.columns !== next.columns
    || Math.abs(current.gapPx - next.gapPx) > GRID_METRIC_DELTA
    || Math.abs(current.rowHeightPx - next.rowHeightPx) > GRID_METRIC_DELTA
    || Math.abs(current.scrollMargin - next.scrollMargin) > GRID_METRIC_DELTA;
}

export type GridMeasureOptions = {
  gapProperty: string;
  defaultGapRem: number;
  cardMinProperty: string;
  defaultCardMinRem: number;
  rowHeightProperty: string;
  defaultRowHeightRem: number;
  maxColumns?: number;
  forceSingleColumnBelowRem?: number;
};

function measureGrid(element: HTMLElement, options: GridMeasureOptions): GridMetrics {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const width = rect.width || element.offsetWidth || window.innerWidth;
  const gapPx = readCssLength(style, options.gapProperty, options.defaultGapRem);
  const cardMinPx = readCssLength(style, options.cardMinProperty, options.defaultCardMinRem);
  const rowHeightPx = readCssLength(style, options.rowHeightProperty, options.defaultRowHeightRem);
  const fixed = options.forceSingleColumnBelowRem && width <= options.forceSingleColumnBelowRem * getRootFontSize();
  const { columns } = resolveGridGeometry({ width, gapPx, cardMinPx, fixedColumns: fixed ? 1 : undefined });
  return {
    columns: Math.min(columns, options.maxColumns ?? columns),
    gapPx,
    rowHeightPx,
    scrollMargin: rect.top + window.scrollY,
  };
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Row height comes from CSS. The gallery measures live cards separately. */
export function useGridMetrics(
  container: RefObject<HTMLElement | null>,
  itemCount: number,
  options: GridMeasureOptions,
  enabled = true,
) {
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: 1,
    gapPx: options.defaultGapRem * 16,
    rowHeightPx: options.defaultRowHeightRem * 16,
    scrollMargin: 0,
  }));
  useBrowserLayoutEffect(() => {
    const element = container.current;
    if (!enabled || !element) return;
    const update = () => {
      const next = measureGrid(element, options);
      setMetrics((current) => gridMetricsChanged(current, next) ? next : current);
    };
    update();
    const frame = window.requestAnimationFrame(update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [container, enabled, itemCount, options]);
  return metrics;
}

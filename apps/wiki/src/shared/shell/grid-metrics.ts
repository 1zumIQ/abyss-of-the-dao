'use client';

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

import { planHighlightSpans, resolveHighlightSpanRange } from './highlight-span-plan';
import type { CommittedTermSpan } from './incremental-highlight-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import type { TermRecord } from '@/modules/catalog/terms/index';

type HighlightLike = {
  add(range: Range): unknown;
};

type HighlightConstructor = new () => HighlightLike;

type HighlightRegistryLike = {
  set(name: string, highlight: HighlightLike): unknown;
  delete(name: string): unknown;
};

export type StreamingPaintResult =
  | { status: 'painted'; versionToken: string; paintedSpanCount: number }
  | { status: 'unsupported' }
  | { status: 'fallback-needed'; reason: string };

export type StreamingHighlightPainter = {
  readonly supported: boolean;
  paint(
    messageId: number,
    snapshot: NormalizedTextSnapshot,
    spans: readonly CommittedTermSpan[],
  ): StreamingPaintResult;
  clear(messageId: number): void;
  dispose(): void;
};

export type StreamingHighlightPainterOptions = {
  widgetId: string;
  root: Document | DocumentFragment | Element;
  getRecord(recordId: string): TermRecord | undefined;
};

type PaintedRanges = {
  character: Range[];
  lore: Range[];
};

const STYLE_ATTRIBUTE = 'data-dao-stream-highlight-style';

/**
 * Paints transient streaming terms through the CSS Custom Highlight API.
 * This leaves host DOM untouched while it is being replaced on every token.
 * Final/reconciled content is still hydrated into interactive dao-term elements.
 */
export function createStreamingHighlightPainter(
  options: StreamingHighlightPainterOptions,
): StreamingHighlightPainter {
  const ownerDocument = resolveOwnerDocument(options.root);
  const view = ownerDocument?.defaultView as (Window & {
    Highlight?: HighlightConstructor;
    CSS?: { highlights?: HighlightRegistryLike };
  }) | null | undefined;
  const HighlightImpl = view?.Highlight;
  const registry = view?.CSS?.highlights;

  if (!ownerDocument || typeof HighlightImpl !== 'function' || !registry) {
    return unsupportedPainter();
  }

  const suffix = cssIdentifier(options.widgetId);
  const names = {
    character: `dao-stream-character-${suffix}`,
    lore: `dao-stream-lore-${suffix}`,
  };
  const rangesByMessageId = new Map<number, PaintedRanges>();
  const style = ownerDocument.createElement('style');
  style.setAttribute(STYLE_ATTRIBUTE, options.widgetId);
  style.textContent = `
    ::highlight(${names.character}) {
      text-decoration-line: underline;
      text-decoration-color: rgba(228, 200, 120, 0.56);
      text-decoration-style: solid;
      text-decoration-thickness: 0.09375rem;
      text-underline-offset: 0.125rem;
    }
    ::highlight(${names.lore}) {
      text-decoration-line: underline;
      text-decoration-color: rgba(121, 205, 193, 0.64);
      text-decoration-style: dotted;
      text-decoration-thickness: 0.09375rem;
      text-underline-offset: 0.125rem;
    }
  `;
  (ownerDocument.head ?? ownerDocument.documentElement).append(style);

  const syncRegistry = (): void => {
    syncHighlightKind('character');
    syncHighlightKind('lore');
  };

  const syncHighlightKind = (kind: keyof PaintedRanges): void => {
    const ranges: Range[] = [];
    for (const painted of rangesByMessageId.values()) {
      ranges.push(...painted[kind]);
    }
    if (ranges.length === 0) {
      registry.delete(names[kind]);
      return;
    }

    const highlight = new HighlightImpl();
    for (const range of ranges) {
      highlight.add(range);
    }
    registry.set(names[kind], highlight);
  };

  return {
    supported: true,
    paint(messageId, snapshot, spans) {
      const planResult = planHighlightSpans(snapshot, spans);
      if (planResult.status !== 'ok') {
        rangesByMessageId.delete(messageId);
        syncRegistry();
        return planResult;
      }

      const painted: PaintedRanges = { character: [], lore: [] };
      for (const plan of planResult.plans) {
        const rangeResult = resolveHighlightSpanRange(snapshot, plan);
        if (rangeResult.status !== 'ok') {
          rangesByMessageId.delete(messageId);
          syncRegistry();
          return { status: 'fallback-needed', reason: rangeResult.reason };
        }
        const kind = options.getRecord(plan.span.recordId)?.kind === 'character'
          ? 'character'
          : 'lore';
        painted[kind].push(rangeResult.range);
      }

      rangesByMessageId.set(messageId, painted);
      syncRegistry();
      return {
        status: 'painted',
        versionToken: snapshot.versionToken,
        paintedSpanCount: spans.length,
      };
    },
    clear(messageId) {
      if (rangesByMessageId.delete(messageId)) {
        syncRegistry();
      }
    },
    dispose() {
      rangesByMessageId.clear();
      registry.delete(names.character);
      registry.delete(names.lore);
      style.remove();
    },
  };
}

function resolveOwnerDocument(
  root: Document | DocumentFragment | Element,
): Document | undefined {
  if (root instanceof Document) {
    return root;
  }
  return root.ownerDocument ?? undefined;
}

function cssIdentifier(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  return normalized || 'widget';
}

function unsupportedPainter(): StreamingHighlightPainter {
  return {
    supported: false,
    paint() {
      return { status: 'unsupported' };
    },
    clear() {},
    dispose() {},
  };
}

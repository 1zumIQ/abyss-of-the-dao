import { planHighlightSpans, resolveHighlightSpanRange } from './span-plan';
import type { CommittedTermSpan } from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import type { TermRecord } from '@daoyuan/content/terms/index';
import { WIKI_ENTRY_KINDS, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

type StreamingPaintResult =
  | { status: 'painted' }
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

type StreamingHighlightPainterOptions = {
  widgetId: string;
  root: Document | DocumentFragment | Element;
  getRecord(recordId: string): TermRecord | undefined;
};

type PaintedRanges = Record<WikiEntryKind, Range[]>;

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
  const view = ownerDocument?.defaultView;
  const HighlightImpl = view?.Highlight;
  const registry = view?.CSS?.highlights;

  if (!ownerDocument || typeof HighlightImpl !== 'function' || !registry) {
    return unsupportedPainter();
  }

  const suffix = cssIdentifier(options.widgetId);
  const names = {
    character: `dao-stream-character-${suffix}`,
    lore: `dao-stream-lore-${suffix}`,
  } satisfies Record<WikiEntryKind, string>;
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

  // A Highlight tracks live Ranges. Keep one Range per ordinal within the
  // message and kind, growing or shrinking only the affected collection.
  const highlights = { character: new HighlightImpl(), lore: new HighlightImpl() };
  const trim = (painted: PaintedRanges, used: Record<WikiEntryKind, number>): void => {
    for (const kind of WIKI_ENTRY_KINDS) {
      const ranges = painted[kind];
      const highlight = highlights[kind];
      while (ranges.length > used[kind]) highlight.delete(ranges.pop()!);
      if (highlight.size === 0) registry.delete(names[kind]);
      else if (registry.get(names[kind]) !== highlight) registry.set(names[kind], highlight);
    }
  };
  const clear = (messageId: number): void => {
    const painted = rangesByMessageId.get(messageId);
    if (!painted) return;
    trim(painted, { character: 0, lore: 0 });
    rangesByMessageId.delete(messageId);
  };

  return {
    supported: true,
    paint(messageId, snapshot, spans) {
      const planResult = planHighlightSpans(snapshot, spans);
      if (planResult.status !== 'ok') {
        clear(messageId);
        return planResult;
      }

      const painted: PaintedRanges = rangesByMessageId.get(messageId) ?? { character: [], lore: [] };
      rangesByMessageId.set(messageId, painted);
      const used = { character: 0, lore: 0 };
      for (const plan of planResult.plans) {
        const kind = options.getRecord(plan.span.recordId)?.kind ?? 'lore';
        const previous = painted[kind][used[kind]++];
        const rangeResult = resolveHighlightSpanRange(snapshot, plan, previous);
        if (rangeResult.status !== 'ok') {
          clear(messageId);
          return { status: 'fallback-needed', reason: rangeResult.reason };
        }
        if (previous) continue;
        painted[kind].push(rangeResult.range);
        highlights[kind].add(rangeResult.range);
      }

      trim(painted, used);
      return { status: 'painted' };
    },
    clear,
    dispose() {
      rangesByMessageId.clear();
      for (const kind of WIKI_ENTRY_KINDS) {
        highlights[kind].clear();
        registry.delete(names[kind]);
      }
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

import type { Root } from 'mdast';
import type { Processor } from 'unified';

type RenderSlot = { parsed?: { source: string; tree: Root } };

// RSC and SSR load separate copies of this module. Only the request accessor
// is shared between bundles. It never holds Markdown outside the request.
const key = Symbol.for('daoyuan.workshop.markdown-render');
const host = globalThis as typeof globalThis & { [key]?: () => RenderSlot };

export function bindMarkdownRenderSlot(current: () => RenderSlot): void {
  host[key] = current;
}

export function offerParsedMarkdown(source: string, tree: Root): void {
  const slot = host[key]?.();
  if (slot) slot.parsed = { source, tree };
}

/** Reuse the GFM parse once. Every renderer plugin still runs on its own tree. */
export function remarkReuseParsedMarkdown(this: Processor): void {
  const slot = host[key]?.();
  const parse = this.parser;
  if (!slot?.parsed || !parse) return;
  this.parser = (source, file) => {
    if (slot.parsed?.source !== source) return parse(source, file);
    const { tree } = slot.parsed;
    slot.parsed = undefined;
    return tree;
  };
}

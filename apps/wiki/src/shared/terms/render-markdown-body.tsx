import { MarkdownBody, type MarkdownBodySource } from '@daoyuan/term-popover/body';
import type { RenderedMarkdownBody } from '@daoyuan/term-popover/markdown';

/**
 * An entry's body as its page stores it. Every page, embed and Modal of an
 * entry renders its body here, so the browser neither parses Markdown nor
 * matches terms to show it.
 */
export function renderMarkdownBody(source: MarkdownBodySource, sharedFragment?: string): RenderedMarkdownBody {
  return { content: <MarkdownBody source={source} sharedFragment={sharedFragment} />, sharedFragment };
}

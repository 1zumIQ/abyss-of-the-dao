/**
 * What a body's elements cannot say about their Markdown. The server writes it
 * on them, so the browser copies a passage without the parser.
 */
export const COPY_ATTRIBUTES = {
  /** A heading's depth, a link's or image's target, or a code block's info string. */
  detail: 'data-markdown',
  /** Template code as written, which copies whole. */
  tag: 'data-markdown-tag',
  /** The tag that starts a branch of a condition. */
  open: 'data-markdown-open',
  /** The tag that ends a condition. */
  close: 'data-markdown-close',
} as const;

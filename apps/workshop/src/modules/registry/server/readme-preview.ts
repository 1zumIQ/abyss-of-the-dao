import 'server-only';

import type { Nodes, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import {
  MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES,
  MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES,
} from '@/modules/registry/domain';

const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});
const utf8Encoder = new TextEncoder();

function unwrapDefaultExport<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null && 'default' in value) {
    return (value as { readonly default: Value }).default;
  }
  return value;
}

const parser = unified()
  .use(unwrapDefaultExport(remarkParse))
  .use(unwrapDefaultExport(remarkGfm));

function countNodes(node: Nodes | Root): number {
  return 1 + ('children' in node
    ? node.children.reduce((count, child) => count + countNodes(child), 0)
    : 0);
}

/**
 * Produces a render-safe README prefix without splitting UTF-8 or Markdown
 * blocks. The same projection is shared by legacy reads and materialized
 * ReleaseDocument reads so both public paths enforce one resource budget.
 */
export function createPublicReleaseReadmePreview(source: string | null): Readonly<{
  preview: string | null;
  previewTruncated: boolean;
}> {
  if (source === null) return Object.freeze({ preview: null, previewTruncated: false });
  const bytes = utf8Encoder.encode(source);
  const byteTruncated = bytes.byteLength > MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES;
  let byteEnd = Math.min(bytes.byteLength, MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES);
  let prefix = '';
  while (byteEnd > 0) {
    try {
      prefix = utf8Decoder.decode(bytes.subarray(0, byteEnd));
      break;
    } catch {
      byteEnd -= 1;
    }
  }

  const tree = parser.parse(prefix) as Root;
  let acceptedNodes = 1;
  let acceptedChildren = 0;
  let previewEnd = 0;
  for (const child of tree.children) {
    const childEnd = child.position?.end.offset;
    if (
      childEnd === undefined
      || (byteTruncated && childEnd >= prefix.length)
    ) break;
    const childNodes = countNodes(child);
    if (acceptedNodes + childNodes > MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES) break;
    acceptedNodes += childNodes;
    acceptedChildren += 1;
    previewEnd = childEnd;
  }

  const nodeTruncated = acceptedChildren < tree.children.length;
  if (!byteTruncated && !nodeTruncated) {
    return Object.freeze({ preview: source, previewTruncated: false });
  }

  return Object.freeze({
    preview: prefix.slice(0, previewEnd),
    previewTruncated: true,
  });
}

import type { Nodes, Root } from 'mdast';
import { workshopMarkdownParser } from '@daoyuan/domain/dymod/markdown-segments';

import {
  MAX_SAFE_MARKDOWN_AST_NODES,
  MAX_README_PREVIEW_BYTES,
} from './limits';

const utf8Encoder = new TextEncoder();

function countNodes(node: Nodes | Root): number {
  return 1 + ('children' in node
    ? node.children.reduce((count, child) => count + countNodes(child), 0)
    : 0);
}

/**
 * Produces a render-safe README prefix without splitting UTF-8 or Markdown
 * blocks. The public release reads and Review's submission preview share
 * this projection, so a reviewer sees the preview the public page will show.
 */
export function createReadmePreview(source: string | null): Readonly<{
  preview: string | null;
  previewTruncated: boolean;
}> {
  if (source === null) return Object.freeze({ preview: null, previewTruncated: false });
  const { read } = utf8Encoder.encodeInto(source, new Uint8Array(Math.min(source.length * 3, MAX_README_PREVIEW_BYTES)));
  const byteTruncated = read < source.length;
  const prefix = source.slice(0, read);

  const tree = workshopMarkdownParser.parse(prefix) as Root;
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
    if (acceptedNodes + childNodes > MAX_SAFE_MARKDOWN_AST_NODES) break;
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

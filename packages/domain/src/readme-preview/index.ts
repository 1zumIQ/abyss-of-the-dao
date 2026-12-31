import type { Nodes, Root } from 'mdast';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import { boundMarkdownMarkers } from '@daoyuan/schema/markdown-nesting';
import { utf8Prefix } from '@daoyuan/schema/text';
import { visitMarkdownResources, workshopMarkdownParser } from '@daoyuan/domain/dymod/markdown-segments';

import { offerParsedMarkdown } from './render';
import {
  MAX_SAFE_MARKDOWN_AST_NODES,
  MAX_README_PREVIEW_BYTES,
} from './limits';

function countNodes(node: Nodes | Root): number {
  return 1 + ('children' in node
    ? node.children.reduce((count, child) => count + countNodes(child), 0)
    : 0);
}

/**
 * A byte cut discards the last block if it reaches the cut. After a blank
 * line, a column-one line starting with a letter cannot close a fence or
 * define a reference. Words and punctuation exclude the greater-than sign
 * that could end an open HTML block. Leave the first letter for the parser to
 * decide which block reaches the cut, without tokenizing the discarded words.
 * Offsets of every preceding block stay exact.
 */
function previewInput(prefix: string): string {
  const start = prefix.lastIndexOf('\n') + 1;
  if (start && prefix[start - 2] !== '\n') return prefix;
  const line = prefix.slice(start);
  if (!/^\p{L}[\p{L}\p{N}\p{P} ]+$/u.test(line)) return prefix;
  return prefix.slice(0, start + (line.codePointAt(0)! > 0xffff ? 2 : 1));
}

function parsePreview(source: string | null) {
  if (source === null) return { preview: null, previewTruncated: false, tree: undefined };
  const prefix = utf8Prefix(source, MAX_README_PREVIEW_BYTES);
  const byteTruncated = prefix.length < source.length;
  // micromark drops an initial BOM before measuring offsets. Preserve the
  // historical full parse in that case, including its exact cut position.
  const hasBom = prefix.startsWith('\uFEFF');
  const input = byteTruncated && !hasBom ? previewInput(prefix) : prefix;
  const tree = workshopMarkdownParser.parse(input) as Root;
  let acceptedNodes = 1;
  let acceptedChildren = 0;
  let previewEnd = 0;
  for (const child of tree.children) {
    const childEnd = child.position?.end.offset;
    if (childEnd === undefined || (byteTruncated && childEnd >= input.length)) break;
    const childNodes = countNodes(child);
    if (acceptedNodes + childNodes > MAX_SAFE_MARKDOWN_AST_NODES) break;
    acceptedNodes += childNodes;
    acceptedChildren += 1;
    previewEnd = childEnd;
  }

  const previewTruncated = byteTruncated || acceptedChildren < tree.children.length;
  const preview = previewTruncated ? prefix.slice(0, previewEnd) : source;
  // A following definition can change how the *earlier* inlines parse. Reuse
  // a cut tree only across a blank line with no possible definitions beyond it.
  if (previewTruncated && (hasBom || !prefix.startsWith('\n\n', previewEnd) || prefix.includes(']:', previewEnd))) {
    return { preview, previewTruncated };
  }
  tree.children.length = acceptedChildren;
  return { preview, previewTruncated, tree };
}

/** Review and public readers use the same UTF-8, whole-block and AST budgets. */
export function createReadmePreview(source: string | null) {
  const { preview, previewTruncated } = parsePreview(source);
  return Object.freeze({ preview, previewTruncated });
}

/** Only the rendered template outline can supply Markdown image destinations. */
function imageDestinations(text: string | null, parsed?: Root): readonly string[] {
  if (text === null || text === '') return [];
  if (!text.includes('![')) {
    if (parsed) offerParsedMarkdown(text, parsed);
    return [];
  }
  // A continuation can start inside a line, where text the whole README reads as words becomes markers.
  const source = boundMarkdownMarkers(prepareTemplateMarkdown(text).source);
  const tree = parsed && source === text ? parsed : workshopMarkdownParser.parse(source) as Root;
  offerParsedMarkdown(source, tree);
  const urls = new Set<string>();
  visitMarkdownResources(tree, (_node, kind, url) => {
    if (kind === 'image') urls.add(url);
  });
  return [...urls];
}

/** Entry text and README continuations have already been bounded by the caller. */
export function markdownImageUrls(text: string): readonly string[] {
  return imageDestinations(text);
}

/** Reuse the parsed visible blocks once, without retaining the AST with a release. */
export function createReadmePreviewWithImages(source: string | null) {
  const { preview, previewTruncated, tree } = parsePreview(source);
  return { preview, previewTruncated, imageUrls: imageDestinations(preview, tree) };
}

import type { Content, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';
import { COPY_ATTRIBUTES } from './copy-attributes';
import { isGeneratedLinkUrl } from './markdown-term-links';

function linkTarget(url: string, title: string | null | undefined): string {
  return title ? `${url} "${title.replace(/"/g, '\\"')}"` : url;
}

function copyAttribute(node: Root | Content): readonly [name: keyof typeof COPY_ATTRIBUTES, value: string] | null {
  switch (node.type) {
    case 'heading': return ['detail', String(node.depth)];
    case 'link': return isGeneratedLinkUrl(node.url) ? null : ['detail', linkTarget(node.url, node.title)];
    case 'image': return ['detail', node.url];
    case 'code': return node.lang ? ['detail', [node.lang, node.meta].filter(Boolean).join(' ')] : null;
    case 'templateCode':
    case 'templateInclude':
    case 'templateInlineTag': return ['tag', node.value];
    // A highlight can cut a condition; its tags stay with the pieces that hold its ends.
    case 'templateBranch':
    case 'templateInlineBranch': return node.tag ? ['open', node.tag] : null;
    case 'templateCondition':
    case 'templateInlineCondition': return node.end ? ['close', node.end] : null;
    default: return null;
  }
}

/** Writes on each element the Markdown it does not show. */
export const remarkCopyAttributes: Plugin<[], Root, Root> = () => (root) => {
  visit(root, (node) => {
    const attribute = copyAttribute(node);
    if (!attribute) return;
    const data: { hProperties?: Record<string, unknown> } = (node.data ??= {});
    data.hProperties = { ...data.hProperties, [COPY_ATTRIBUTES[attribute[0]]]: attribute[1] };
  });
};

import type { Nodes, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';

import {
  MAX_SAFE_MARKDOWN_AST_NODES,
  MAX_README_PREVIEW_BYTES,
} from './limits';

import { createReadmePreview, createReadmePreviewWithImages, markdownImageUrls } from './index';
import { utf8Prefix } from '@daoyuan/schema/text';

const parser = unified().use(remarkParse).use(remarkGfm);

function countNodes(node: Nodes | Root): number {
  return 1 + ('children' in node
    ? node.children.reduce((count, child) => count + countNodes(child), 0)
    : 0);
}

describe('README preview', () => {
  it('cuts an over-budget multibyte README only at a UTF-8 and block boundary', () => {
    const source = [
      'complete intro',
      '界'.repeat(MAX_README_PREVIEW_BYTES),
      'complete raw tail',
    ].join('\n\n');
    expect(Buffer.byteLength(source)).toBeGreaterThan(
      MAX_README_PREVIEW_BYTES,
    );

    const projection = createReadmePreview(source);

    expect(projection.previewTruncated).toBe(true);
    expect(projection.preview).toBe('complete intro');
    expect(Buffer.byteLength(projection.preview ?? '')).toBeLessThanOrEqual(
      MAX_README_PREVIEW_BYTES,
    );
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.from(projection.preview ?? ''),
    )).not.toThrow();
    expect(source).toMatch(/complete raw tail$/u);
  });

  it('previews a README whole at the byte budget and drops the block that crosses it', () => {
    const intro = 'complete intro';
    const source = `${intro}\n\n${'界'.repeat((MAX_README_PREVIEW_BYTES - intro.length - 2) / 3)}`;
    expect(Buffer.byteLength(source)).toBe(MAX_README_PREVIEW_BYTES);

    expect(createReadmePreview(source))
      .toEqual({ preview: source, previewTruncated: false });
    expect(createReadmePreview(`${source}x`))
      .toEqual({ preview: intro, previewTruncated: true });
  });

  it('omits a first block that crosses the byte budget', () => {
    const source = `${'界'.repeat(MAX_README_PREVIEW_BYTES / 2)}\n\ncomplete tail`;

    expect(createReadmePreview(source))
      .toEqual({ preview: '', previewTruncated: true });
  });

  it('keeps the full parser cut for a final paragraph, an open fence and a leading BOM', () => {
    for (const head of ['# heading', '~~~ text', '\uFEFF# heading']) {
      const source = `${head}\n\n${'𐀀界，words！ '.repeat(6_000)}`;
      const prefix = utf8Prefix(source, MAX_README_PREVIEW_BYTES);
      const blocks = parser.parse(prefix).children;
      const end = blocks.map(child => child.position?.end.offset).filter(offset => offset !== undefined && offset < prefix.length).at(-1) ?? 0;
      expect(createReadmePreview(source)).toEqual({ preview: prefix.slice(0, end), previewTruncated: true });
    }
  });

  it('resolves only visible reference images, including a template outline', () => {
    const url = 'https://images.example/visible.webp';
    const visible = `![alt][id]\n\n[id]: ${url}`;
    expect(createReadmePreviewWithImages(visible).imageUrls).toEqual([url]);
    expect(createReadmePreviewWithImages(`![alt][id]\n\n${'word\n\n'.repeat(1_100)}[id]: ${url}`).imageUrls).toEqual([]);
    const template = `<% if (awake) { %>\n\n    ![scene](${url})\n\n<% } %>`;
    expect(createReadmePreviewWithImages(template).imageUrls).toEqual([url]);
  });

  it.each([['lists', '- '], ['quotes', '>']])('finds the images behind %s nested too deep to draw', (_, marker) => {
    const url = 'https://images.example/deep.webp';
    expect(markdownImageUrls(`${marker.repeat(6_000)}![scene](${url})\n\nafter`)).toEqual([url]);
  });

  it('caps a sub-64 KiB README by parsed AST nodes, not string length', () => {
    const paragraphCount = 3_000;
    const source = 'block\n\n'.repeat(paragraphCount);
    expect(Buffer.byteLength(source)).toBeLessThan(
      MAX_README_PREVIEW_BYTES,
    );

    const projection = createReadmePreview(source);

    expect(projection.previewTruncated).toBe(true);

    const tree = parser.parse(projection.preview ?? '') as Root;
    expect(countNodes(tree)).toBeLessThanOrEqual(
      MAX_SAFE_MARKDOWN_AST_NODES,
    );
    expect(tree.children.length).toBeLessThan(paragraphCount);
    expect(projection.preview).toMatch(/block$/u);
  });
});

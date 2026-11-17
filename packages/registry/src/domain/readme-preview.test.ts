import type { Nodes, Root } from 'mdast';
import * as remarkGfmModule from 'remark-gfm';
import * as remarkParseModule from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';

import {
  MAX_SAFE_MARKDOWN_AST_NODES,
  MAX_README_PREVIEW_BYTES,
} from './contracts';

import { createReadmePreview } from './readme-preview';

function unwrapDefault<Value>(value: unknown): Value {
  let current = value;
  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }
  return current as Value;
}

const parser = unified()
  .use(unwrapDefault<typeof remarkParseModule.default>(
    remarkParseModule.default ?? remarkParseModule,
  ))
  .use(unwrapDefault<typeof remarkGfmModule.default>(
    remarkGfmModule.default ?? remarkGfmModule,
  ));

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

  it('caps a sub-64 KiB README by parsed AST nodes, not string length', () => {
    const paragraphCount = 3_000;
    const source = 'block\n\n'.repeat(paragraphCount);
    expect(Buffer.byteLength(source)).toBeLessThan(
      MAX_README_PREVIEW_BYTES,
    );

    const projection = createReadmePreview(source);

    expect(projection.previewTruncated).toBe(true);
    expect(projection.preview).not.toBe(source);

    const tree = parser.parse(projection.preview ?? '') as Root;
    expect(countNodes(tree)).toBeLessThanOrEqual(
      MAX_SAFE_MARKDOWN_AST_NODES,
    );
    expect(tree.children.length).toBeLessThan(paragraphCount);
    expect(projection.preview).toMatch(/block$/u);
  });
});

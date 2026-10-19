import type { Nodes, Root } from 'mdast';
import * as remarkGfmModule from 'remark-gfm';
import * as remarkParseModule from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';

import {
  MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES,
  MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES,
} from '@/modules/registry/domain';

import { createPublicReleaseReadmePreview } from './readme-preview';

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

describe('public Registry README preview', () => {
  it('cuts an over-budget multibyte README only at a UTF-8 and block boundary', () => {
    const source = [
      'complete intro',
      '界'.repeat(MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES),
      'complete raw tail',
    ].join('\n\n');
    expect(Buffer.byteLength(source)).toBeGreaterThan(
      MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES,
    );

    const projection = createPublicReleaseReadmePreview(source);

    expect(projection.previewTruncated).toBe(true);
    expect(projection.preview).toBe('complete intro');
    expect(Buffer.byteLength(projection.preview ?? '')).toBeLessThanOrEqual(
      MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES,
    );
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.from(projection.preview ?? ''),
    )).not.toThrow();
    expect(source).toMatch(/complete raw tail$/u);
  });

  it('caps a sub-64 KiB README by parsed AST nodes, not string length', () => {
    const paragraphCount = 3_000;
    const source = 'block\n\n'.repeat(paragraphCount);
    expect(Buffer.byteLength(source)).toBeLessThan(
      MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES,
    );

    const projection = createPublicReleaseReadmePreview(source);

    expect(projection.previewTruncated).toBe(true);
    expect(projection.preview).not.toBe(source);

    const tree = parser.parse(projection.preview ?? '') as Root;
    expect(countNodes(tree)).toBeLessThanOrEqual(
      MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES,
    );
    expect(tree.children.length).toBeLessThan(paragraphCount);
    expect(projection.preview).toMatch(/block$/u);
  });
});

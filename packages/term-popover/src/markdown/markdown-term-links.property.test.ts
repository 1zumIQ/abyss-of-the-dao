import fc from 'fast-check';
import type { PhrasingContent, Root, RootContent } from 'mdast';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { createResolvedTermMatcher } from '@daoyuan/content/terms/domain';

import {
  buildMarkdownTermCandidates,
  normalizeSelectedFragment,
  normalizeShareHighlightCandidates,
  remarkResolvedTermLinks,
  remarkSearchHighlights,
} from './markdown-term-links';

const isMark = (node: RootContent | Root) => node.type === 'emphasis'
  && (node.data as { hName?: string } | undefined)?.hName === 'mark';

/** Characters and images in document order. */
function tokens(node: RootContent | Root): string[] {
  if (node.type === 'text') return Array.from(node.value);
  if (node.type === 'image') return [`<img:${node.alt}>`];
  return 'children' in node ? (node.children as RootContent[]).flatMap(tokens) : [];
}

/** Every link with the text it holds, in document order. */
function links(node: RootContent | Root): string[] {
  if (node.type === 'link') return [`${node.url}|${tokens(node).join('')}`, ...node.children.flatMap(links)];
  return 'children' in node ? (node.children as RootContent[]).flatMap(links) : [];
}

function marksHoldingLinks(node: RootContent | Root, insideMark = false): number {
  if (node.type === 'link' && insideMark) return 1;
  if (!('children' in node)) return 0;
  return (node.children as RootContent[])
    .reduce((count, child) => count + marksHoldingLinks(child, insideMark || isMark(node)), 0);
}

const matcher = createResolvedTermMatcher(buildMarkdownTermCandidates({
  characterNames: ['Snow', '林雪', '雪'],
  excludeCharacterTerms: new Set(),
  excludeLoreTerms: new Set(),
}));

const wordArb = fc.constantFrom('Snow', 'Sn', 'ow', 'S', 'w', ' ', '林雪', '雪', '林', 'SNOW');
// CommonMark never nests a link in a link; formatting may hold a link.
const phrasingArb: fc.Arbitrary<PhrasingContent> = fc.letrec<{ node: PhrasingContent; linkFree: PhrasingContent }>((tie) => ({
  linkFree: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    wordArb.map((value): PhrasingContent => ({ type: 'text', value })),
    fc.nat({ max: 9 }).map((index): PhrasingContent => ({ type: 'image', url: `/${index}.png`, alt: `i${index}` })),
    fc.record({
      type: fc.constantFrom('strong' as const, 'emphasis' as const),
      children: fc.array(tie('linkFree'), { maxLength: 3 }),
    }) as fc.Arbitrary<PhrasingContent>,
  ),
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    tie('linkFree'),
    fc.record({
      type: fc.constantFrom('strong' as const, 'emphasis' as const),
      children: fc.array(tie('node'), { maxLength: 3 }),
    }) as fc.Arbitrary<PhrasingContent>,
    fc.array(tie('linkFree'), { minLength: 1, maxLength: 3 })
      .map((children): PhrasingContent => ({ type: 'link', url: '/guide', children: children as never })),
  ),
})).node;
const paragraphArb = fc.array(phrasingArb, { minLength: 1, maxLength: 6 })
  .map((children): Root => ({ type: 'root', children: [{ type: 'paragraph', children }] }));
const queryArb = fc.array(fc.constantFrom('Snow', 'now', 'ow', 'S', '雪', '林雪', 'snow'), { minLength: 1, maxLength: 2 })
  .map((parts) => parts.join(' '));

describe('Markdown term links and search highlights', () => {
  it('keep every character, image and link, and never wrap a link in a search highlight', () => {
    fc.assert(
      fc.property(paragraphArb, queryArb, (tree, query) => {
        const before = tokens(tree);
        // The plugins rewrite their tree in place; keep the generated one intact.
        const linked = unified().use(remarkResolvedTermLinks(matcher)).runSync(structuredClone(tree));
        const linkedLinks = links(linked);
        const highlighted = unified().use(remarkSearchHighlights(query)).runSync(linked);

        expect(tokens(linked)).toEqual(before);
        expect(tokens(highlighted)).toEqual(before);
        expect(links(highlighted)).toEqual(linkedLinks);
        expect(marksHoldingLinks(highlighted)).toBe(0);
      }),
      { numRuns: 300, seed: 20261218 },
    );
  });

  it('never links a term inside an authored link', () => {
    fc.assert(
      fc.property(paragraphArb, (tree) => {
        const authored = links(tree);
        const linked = unified().use(remarkResolvedTermLinks(matcher)).runSync(structuredClone(tree));
        expect(links(linked).filter((link) => !link.startsWith('term://'))).toEqual(authored);
        const nested = (node: RootContent | Root, insideLink: boolean): number => {
          if (node.type === 'link' && insideLink) return 1;
          if (!('children' in node)) return 0;
          return (node.children as RootContent[])
            .reduce((count, child) => count + nested(child, insideLink || node.type === 'link'), 0);
        };
        expect(nested(linked, false)).toBe(0);
      }),
      { numRuns: 200, seed: 20261219 },
    );
  });
});

const fragmentArb = fc.array(
  fc.oneof(
    fc.constantFrom('\n', '\r\n', '\r', ' ', '\t', '😀', '雪', 'a'),
    fc.string({ maxLength: 20, unit: 'grapheme' }),
  ),
  { maxLength: 80 },
).map((parts) => parts.join(''));

describe('selected fragment normalization', () => {
  it('is idempotent, bounded, trimmed per line and never splits a surrogate pair', () => {
    fc.assert(
      fc.property(fc.oneof(fragmentArb, fragmentArb.map((part) => part.repeat(30))), (fragment) => {
        const normalized = normalizeSelectedFragment(fragment);
        expect(normalizeSelectedFragment(normalized)).toBe(normalized);
        expect(normalized.length).toBeLessThanOrEqual(800);
        // A lone surrogate is the only thing encodeURIComponent rejects.
        expect(() => encodeURIComponent(normalized)).not.toThrow();
        for (const line of normalized ? normalized.split('\n') : []) {
          expect(line).not.toBe('');
          expect(line.trim()).toBe(line);
        }
      }),
      { numRuns: 200, seed: 20261220 },
    );
  });
});

describe('share highlight candidates', () => {
  it('yields unique candidates of at least two code points, longest first', () => {
    fc.assert(
      fc.property(fragmentArb, (fragment) => {
        const groups = normalizeShareHighlightCandidates(fragment);
        for (const group of groups) {
          expect(group.length).toBeGreaterThan(0);
          expect(new Set(group).size).toBe(group.length);
          for (const [index, candidate] of group.entries()) {
            expect(Array.from(candidate).length).toBeGreaterThanOrEqual(2);
            if (index > 0) expect(candidate.length).toBeLessThanOrEqual(group[index - 1]!.length);
          }
        }
      }),
      { numRuns: 200, seed: 20261221 },
    );
  });
});

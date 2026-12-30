import fc from 'fast-check';
import type { Nodes, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';

import { hasTemplateCode, prepareTemplateMarkdown } from './index';

/** Everything the tree shows or copies as written, in reading order. */
function written(node: Nodes): string {
  if (node.type === 'code') return [node.lang, node.meta, node.value].filter(Boolean).join(' ');
  if (node.type === 'image') return node.alt ?? '';
  if ('value' in node) return node.value;
  if (!('children' in node)) return '';
  const tag = node.type === 'templateBranch' || node.type === 'templateInlineBranch' ? node.tag : '';
  const end = node.type === 'templateCondition' || node.type === 'templateInlineCondition' ? node.end : '';
  return [tag, ...node.children.map(written), end].join(' ');
}

function treeOf(source: string): Root {
  const prepared = prepareTemplateMarkdown(source);
  const processor = unified().use(remarkParse).use(remarkGfm).use(prepared.remarkPlugins);
  return processor.runSync(processor.parse(prepared.source)) as Root;
}

const read = (source: string): string => written(treeOf(source));

const TAG = '<%= x %>';
/** The text a reader sees, with a tag as the word `x` and each formatted part in brackets. */
function formatted(node: Nodes): string {
  if (node.type === 'templateInlineTag') return node.text;
  if ('value' in node) return node.value;
  const content = 'children' in node ? node.children.map(formatted).join('') : '';
  return ['strong', 'emphasis', 'delete'].includes(node.type) ? `[${content}]` : content;
}
/** The same reading by plain Markdown, where a single tilde strikes nothing out either. */
const plain = unified().use(remarkParse).use(remarkGfm, { singleTilde: false });

type Span = Readonly<{ marker: string; left: string; first: string; last: string; right: string }>;
const spanArb: fc.Arbitrary<Span> = fc.record({
  marker: fc.constantFrom('**', '*', '_', '***', '~~'),
  left: fc.constantFrom('', '的', '，', 'a', TAG),
  first: fc.constantFrom('好', '（', 'a', TAG),
  last: fc.constantFrom('感', '：', ':', '）', 'a', TAG),
  right: fc.constantFrom('', '点', '。', 'a', TAG),
});
const spanText = ({ marker, left, first, last, right }: Span) => `${left}${marker}${first}好感${last}${marker}${right}`;
const isWord = (text: string) => text === TAG || /^[a的点好感]$/.test(text);
/** Between a tag and punctuation, a delimiter does not do for a word what the author wrote it for. */
const isMeant = ({ marker, left, first, last, right }: Span) => (
  [[left, first], [right, last]].every(([outside, inside]) => (
    !isWord(outside!) || (isWord(inside!) ? marker !== '_' : outside === TAG)
  ))
);

/** A document's words, numbered by the test, with its tag delimiters its ranges and the private character the display borrows. */
const contentOf = (text: string) => text.match(/w\d+|<%|%>|\uE000|(?<!~)~(?!~)/g) ?? [];

/** `#` stands for a word of its own. A text without template code keeps plain Markdown, so `last` can end each with a tag. */
function documentArb(pieces: readonly string[], separators: readonly string[], maxLength: number, last = ''): fc.Arbitrary<string> {
  return fc.array(fc.tuple(fc.constantFrom(...pieces), fc.constantFrom(...separators)), { maxLength }).map((parts) => {
    let words = 0;
    return `${parts.flat().join('')}${last}`.replaceAll('#', () => `w${words += 1}`);
  });
}

const tags = [
  '<% if (#) { %>', '<%_ if (has(")", #) && "{") { -%>', '<% } else if (#) { %>', '<% } else { %>', '<% } %>', '<%_ } _%>',
  '<% for (const a of #) { %>', '<% list.forEach((#) => { %>', '<% }) %>', '<%\nconst a = `#|**`;\n\nconst b = { c: "}" };\n%>',
  '<%# # %>', '<%= # || "**|`" %>', '<%- await getwi(null, "#") -%>', '<% const # = 1; %><% if (a) { b(); } %>',
];
const text = [
  '#', '**#**', '- #', '1. #', '# | #', '| # | # |\n| - | - |\n| # | # |', '> #', '`# <% # %>`', '\n```js #\n  # <%= # %>\n```\n', '\n@@if # **\n', '\uE000', '#~#',
];
const separators = ['', ' ', '\n', '\n\n', '\n  ', '\n    ', '\n\t', '\r\n      '];

describe('template Markdown display', () => {
  it('keeps every word and tag once and in order', () => {
    fc.assert(
      fc.property(documentArb([...tags, ...text], separators, 14, '\n<%= # %>'), (source) => {
        expect(contentOf(read(source))).toEqual(contentOf(source));
      }),
      { numRuns: 300, seed: 20261243 },
    );
  });

  it('loses nothing to broken tags, fences and code spans', () => {
    const fragments = [
      '<%', '%>', '<%=', '-%>', '{', '}', 'if (', ')', '} else', 'getwi(null, "', '"', "'", '`', '``', '```', '~~~', '/*', '//', '@@a', '\uE000', '\uE0001\uE000',
      '\\', '~', '- ', '> ', '|', '# ', '#', '#', '#',
    ];
    fc.assert(
      fc.property(documentArb(fragments, separators, 30, '\n<%= # %>'), (source) => {
        // A fence left open takes the last tag in, and the text is plain Markdown.
        fc.pre(hasTemplateCode(source));
        expect(contentOf(read(source))).toEqual(contentOf(source));
      }),
      { numRuns: 300, seed: 20261244 },
    );
  });

  it('returns a text without template code as it is', () => {
    fc.assert(
      fc.property(documentArb([...text.filter((piece) => !piece.includes('@@')), '<div>', '100%'], separators, 14), (source) => {
        expect(prepareTemplateMarkdown(source)).toEqual({ source, remarkPlugins: [] });
        expect(hasTemplateCode(source)).toBe(false);
      }),
      { numRuns: 100, seed: 20261245 },
    );
  });

  it('formats beside a tag what the author marked', () => {
    fc.assert(
      fc.property(fc.array(spanArb.filter(isMeant), { minLength: 1, maxLength: 4 }), (spans) => {
        const source = `${spans.map(spanText).join(' ')} ${TAG}`;
        const expected = spans.map(({ marker, left, first, last, right }) => (
          `${left}${marker === '***' ? '[[' : '['}${first}好感${last}${marker === '***' ? ']]' : ']'}${right}`
        ));
        expect(formatted(treeOf(source))).toBe(`${expected.join(' ')} ${TAG}`.replaceAll(TAG, 'x'));
      }),
      { numRuns: 300, seed: 20261246 },
    );
  });

  it('formats beside a tag as beside a word where no delimiter needs more', () => {
    fc.assert(
      fc.property(spanArb.filter((span) => !isMeant(span)), (span) => {
        const source = `${spanText(span)} ${TAG}`;
        expect(formatted(treeOf(source))).toBe(formatted(plain.parse(source.replaceAll(TAG, 'x'))));
      }),
      { numRuns: 200, seed: 20261247 },
    );
  });
});

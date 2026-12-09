import fc from 'fast-check';
import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { describe, expect, it } from 'vitest';

import { prepareTemplateMarkdown } from './index';

const PLACEHOLDER_STEM = 'DAOYUANTEMPLATE';

type Piece = { text: string; template?: string };

// Template bodies with the characters Markdown reads: pipes, emphasis, angle brackets, backticks.
const templateBodyArb = fc.string({ unit: fc.constantFrom(' ', 'x', '|', '=', '-', '*', '_', '<', '>', '[', ']', '(', ')', '`', '"'), maxLength: 10 });
const pieceArb: fc.Arbitrary<Piece> = fc.oneof(
  { weight: 3, arbitrary: templateBodyArb.map((body) => ({ text: `<%${body}%>`, template: `<%${body}%>` })) },
  {
    weight: 1,
    arbitrary: fc.tuple(fc.constantFrom('', '> ', '  '), fc.stringMatching(/^[a-zA-Z][a-z]{0,5}$/u), templateBodyArb.filter((body) => !body.includes('<%')))
      .map(([lead, name, rest]) => ({ text: `\n${lead}@@${name}${rest}\n`, template: `@@${name}${rest}` })),
  },
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      'a', 'x | y', '| a | b |\n| - | - |\n| c | d |', '*em*', '**', '_', '[', '](https://example.com)', '![alt', '- item', '1. one',
      '# h', '> quote', '\\', '&amp;', '<b>', '`code`', '``a`b``', '\n```js\ncode\n```\n', PLACEHOLDER_STEM.toLowerCase(),
    ).map((text) => ({ text })),
  },
);
const documentArb = fc.array(fc.tuple(pieceArb, fc.constantFrom('', ' ', '\n', '\n\n')), { maxLength: 8 });

const processor = unified().use(remarkParse).use(remarkGfm);

function render(source: string) {
  const prepared = prepareTemplateMarkdown(source);
  const tree = unified().use(remarkParse).use(remarkGfm).use(prepared.remarkPlugins).runSync(processor.parse(prepared.source)) as Root;
  const shown: string[] = [];
  const html: string[] = [];
  const strings: string[] = [];
  visit(tree, (node) => {
    for (const value of Object.values(node)) if (typeof value === 'string') strings.push(value);
    if (node.type === 'html') html.push(node.value);
    else if ('value' in node) shown.push(node.value);
  });
  return { shown, html, strings };
}

describe('template Markdown display', () => {
  it('shows every template as written and in order, and leaks no placeholder', () => {
    fc.assert(
      fc.property(documentArb, (pieces) => {
        const source = pieces.map(([piece, separator]) => `${piece.text}${separator}`).join('');
        // Code pieces are whole, so by construction no template lies inside code.
        const templates = pieces.flatMap(([piece]) => (piece.template === undefined ? [] : [piece.template]));
        const { shown, html, strings } = render(source);
        expect(strings.filter((value) => value.includes(PLACEHOLDER_STEM))).toEqual([]);
        // An HTML block hides its whole text, templates included; every other template shows verbatim, in order.
        const visible = templates.filter((template) => !html.some((value) => value.includes(template)));
        const display = shown.join('');
        let from = 0;
        for (const template of visible) {
          const at = display.indexOf(template, from);
          expect({ template, shown: at >= 0 }).toEqual({ template, shown: true });
          from = at + template.length;
        }
      }),
      { numRuns: 300, seed: 20261243 },
    );
  });
});

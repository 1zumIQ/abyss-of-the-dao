import type { Link, LinkReference, Nodes, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { describe, expect, it } from 'vitest';

import { prepareTemplateMarkdown } from './index';

function tree(source: string): Root {
  const prepared = prepareTemplateMarkdown(source);
  const processor = unified().use(remarkParse).use(remarkGfm).use(prepared.remarkPlugins);
  return processor.runSync(processor.parse(prepared.source)) as Root;
}

function linksOf(root: Root): Array<Link | LinkReference> {
  const links: Array<Link | LinkReference> = [];
  visit(root, (node) => {
    if (node.type === 'link' || node.type === 'linkReference') links.push(node);
  });
  return links;
}

it('renders a link whose address is a template as text without an address', () => {
  const [link] = linksOf(tree('[open](<%= url %>)'));
  expect(link).toMatchObject({ type: 'link', url: '' });
  // Strict equality: the undefined href must be present to replace the link's address.
  expect(link?.data).toStrictEqual({ hName: 'span', hProperties: { href: undefined } });
});

it('renders a reference to a templated definition as text without an address', () => {
  const [reference] = linksOf(tree('[open][dest]\n\n[dest]: <%= url %>'));
  expect(reference).toMatchObject({ type: 'linkReference' });
  expect(reference?.data).toStrictEqual({ hName: 'span', hProperties: { href: undefined } });
});

it('keeps a link with a plain address navigable', () => {
  const [link] = linksOf(tree('[open](https://example.com) <%= name %>'));
  expect(link).toMatchObject({ type: 'link', url: 'https://example.com' });
  expect(link!.data).toBeUndefined();
});

/** A tree as one line per block: its type and own words, indented under its parent. */
function outline(node: Nodes, depth = 0): string {
  const line = (text: string) => `${'  '.repeat(depth)}${text}`;
  const inline = (child: Nodes): string => {
    if (child.type === 'templateInlineCondition') return child.children.map((branch) => `{${branch.data.hProperties!.test || 'else'}: ${inline(branch)}}`).join('');
    if (child.type === 'templateInlineTag') return `[${child.text}]`;
    return 'value' in child ? child.value : 'children' in child ? child.children.map(inline).join('') : '';
  };
  switch (node.type) {
    case 'paragraph': case 'heading': case 'tableCell': return line(`${node.type}: ${inline(node)}`);
    case 'code': case 'templateCode': return line(`${node.type}: ${node.value.replaceAll('\n', '⏎')}`);
    case 'templateIncludes': return line(`${node.type}: ${node.children.map(({ data }) => data.hProperties!.name).join(', ')}`);
    default: return [
      line(node.type === 'templateBranch' ? `${node.type}: ${node.data.hProperties!.test || 'else'}` : node.type),
      ...('children' in node ? node.children.map((child) => outline(child, depth + 1)) : []),
    ].join('\n');
  }
}
const blocks = (source: string) => outline(tree(source)).split('\n').slice(1).map((line) => line.slice(2));

describe('conditions', () => {
  it('puts whole lines inside their branch as Markdown', () => {
    expect(blocks([
      '<% if (has(")", a) && !b) { %>', '| x | y |', '| - | - |', '| 1 | 2 |', '<%_ } else if (c) { -%>', '# Title', '<% } else { %>', '- item', '<% } %>', 'after',
    ].join('\n'))).toEqual([
      'templateCondition',
      '  templateBranch: has(")", a) && !b',
      '    table', '      tableRow', '        tableCell: x', '        tableCell: y', '      tableRow', '        tableCell: 1', '        tableCell: 2',
      '  templateBranch: c', '    heading: Title',
      '  templateBranch: else', '    list', '      listItem', '        paragraph: item',
      'paragraph: after',
    ]);
  });

  it('keeps a condition inside a line in its sentence', () => {
    expect(blocks('- calm<% if (a) { %>, **smiling**<% } else { %> and <%= mood %><% } %>.')).toEqual([
      'list', '  listItem', '    paragraph: calm{a: , smiling}{else:  and [mood]}.',
    ]);
  });

  it('nests, and starts new blocks where a condition begins or ends inside a line', () => {
    expect(blocks('- one<% if (a) { %>\n- two<% if (b) { %>\n- three<% } %><% } %>\n- four')).toEqual([
      'list', '  listItem', '    paragraph: one',
      'templateCondition', '  templateBranch: a', '    list', '      listItem', '        paragraph: two',
      '    templateCondition', '      templateBranch: b', '        list', '          listItem', '            paragraph: three',
      'list', '  listItem', '    paragraph: four',
    ]);
  });

  it('leaves tags that do not pair up as code, with their text in place', () => {
    expect(blocks('<% for (const x of xs) { %>\n- <%= x %>\n<% } %>\n<% if (a) { %>\ntext')).toEqual([
      'templateCode: <% for (const x of xs) { %>',
      'list', '  listItem', '    paragraph: [x]',
      'templateCode: <% } %>⏎<% if (a) { %>',
      'paragraph: text',
    ]);
  });
});

describe('code and loaded entries', () => {
  it('joins consecutive code that prints nothing', () => {
    expect(blocks('@@private\n\n<%\nconst a = `# no`;\n%>\n<%# note %>\ntext <%# aside %>')).toEqual([
      'templateCode: @@private⏎⏎<%⏎const a = `# no`;⏎%>⏎<%# note %>', 'paragraph: text [<%# aside %>]',
    ]);
  });

  it('lists entries loaded on their own lines and keeps one in a sentence as a value', () => {
    expect(blocks("<%- await getwi(null, 'One') -%>\n<%= getwi(null, \"It's two\") %>\n<%- await getwi(null, name) %>\nsee <%- getwi(null, 'One') %>")).toEqual([
      "templateIncludes: One, It's two", 'paragraph: [await getwi(null, name)]', "paragraph: see [getwi(null, 'One')]",
    ]);
  });
});

describe('outlines', () => {
  it('groups deeper lines under their line, and starts each block at its own margin', () => {
    expect(blocks('Rules:\n  First:\n      - a\n        - b\n        more\n  Second\n  <%= x %>\nEnd')).toEqual([
      'paragraph: Rules:',
      'templateIndent',
      '  paragraph: First:',
      '  templateIndent', '    list', '      listItem', '        paragraph: a', '        list', '          listItem', '            paragraph: b', '        paragraph: more',
      '  paragraph: Second', '  paragraph: [x]',
      'paragraph: End',
    ]);
  });

  it('keeps the outline of the text around code at the margin', () => {
    expect(blocks('A\n  b\n<% if (x) { %>\n    c\n<% } %>\n  d')).toEqual([
      'paragraph: A', 'templateIndent', '  paragraph: b',
      'templateCondition', '  templateBranch: x', '    paragraph: c',
      'templateIndent', '  paragraph: d',
    ]);
  });

  it('keeps the contents of an indented fence, tags included', () => {
    const fence = (margin: string) => ['```js', 'if (a) {', '  <%= b %>', '}', '```'].map((line) => margin + line).join('\n');
    const [, code] = tree(`A <%= x %>\n${fence('    ')}\nB`).children;
    expect(code).toMatchObject({ type: 'templateIndent', children: [{ type: 'code', lang: 'js', value: 'if (a) {\n  <%= b %>\n}' }] });
  });

  it('resolves a reference whose definition stands in another branch', () => {
    expect(linksOf(tree('<% if (a) { %>\n[open][dest]\n<% } %>\n\n[dest]: https://example.com'))).toMatchObject([{ type: 'linkReference', identifier: 'dest' }]);
  });

  it('reads a range as text, not as struck out', () => {
    expect(blocks('0~5, 6~10 <%= x %>')).toEqual(['paragraph: 0~5, 6~10 [x]']);
  });
});

describe('formatting beside template code', () => {
  const strong = (source: string) => {
    const found: string[] = [];
    visit(tree(source), 'strong', (node) => {
      found.push(node.children.map((child) => ('value' in child ? child.value : '')).join(''));
    });
    return found;
  };

  it.each([
    ['**好感度：**<%= x %>', ['好感度：']],
    ['**Mood:**<%= x %> and **more**', ['Mood:', 'more']],
    ['的**<%= x %>**点', ['<%= x %>']],
    ['<%= x %>**（笑）**', ['（笑）']],
    ['**好感度：**<%= x %>，的**主角**', ['好感度：', '主角']],
    ['**（笑）**~ <%= x %>', ['（笑）']],
    ['`**a:` **<%= x %>', []],
  ])('reads %s', (source, expected) => {
    expect(strong(source)).toEqual(expected);
  });

  it.each(['\\~a', '\\\\\\~a'])('shows no escape for %s', (escaped) => {
    expect(blocks(`${escaped} <%= x %>`)).toEqual([`paragraph: ${escaped.replace('\\~', '~').replace('\\\\', '\\')} [x]`]);
  });
});

describe('hostile nesting', () => {
  it.each([
    ['conditions', (index: number) => `${'<% if (a) { %>'}\nw${index}\n`, '<% } %>\n'],
    ['deeper lines', (index: number) => `${' '.repeat(index)}w${index}\n<% x() %>\n`, ''],
  ])('stays shallow under many nested %s and keeps every word', (_, opening, closing) => {
    const count = 150;
    const root = tree(Array.from({ length: count }, (_unused, index) => opening(index)).join('') + closing.repeat(count));

    const depth = (node: Nodes): number => ('children' in node ? 1 + Math.max(0, ...node.children.map(depth)) : 0);
    const words: string[] = [];
    visit(root, 'text', ({ value }) => { words.push(...value.match(/w\d+/g) ?? []); });
    expect(depth(root)).toBeLessThan(100);
    expect(new Set(words).size).toBe(count);
  });
});

import type { Link, LinkReference, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { expect, it } from 'vitest';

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

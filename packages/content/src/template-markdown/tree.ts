import type { BlockContent, DefinitionContent, Literal, Nodes, Parent, Parents, PhrasingContent, Root } from 'mdast';
import { visit } from 'unist-util-visit';

import { MARKS, type Condition, type ConditionPart, type TemplateTag, type Token } from './scan';

/** How a template node becomes an element; the renderer draws the `template-*` ones. */
type ElementData = {
  hName: string;
  hProperties?: Record<string, string>;
  hChildren?: { type: 'text'; value: string }[];
};

/** Template code that stands on its own lines, as written. */
export interface TemplateCode extends Literal { type: 'templateCode'; data: ElementData }
/** A tag inside a sentence: `value` is the tag as written, `text` what the sentence shows for it. */
export interface TemplateInlineTag extends Literal { type: 'templateInlineTag'; text: string; data: ElementData }
/** A tag that loads another entry by name. */
export interface TemplateInclude extends Literal { type: 'templateInclude'; data: ElementData }
export interface TemplateIncludes extends Parent { type: 'templateIncludes'; children: TemplateInclude[]; data: ElementData }
/** Lines deeper than the line above them. */
interface TemplateIndent extends Parent {
  type: 'templateIndent';
  children: (BlockContent | DefinitionContent)[];
  data: ElementData;
}
/** One branch of a condition; `tag` is the tag that starts it, as written. */
export interface TemplateBranch extends Parent {
  type: 'templateBranch';
  tag: string;
  children: (BlockContent | DefinitionContent)[];
  data: ElementData;
}
/** A condition around whole lines; `end` is the tag that ends it, as written. */
export interface TemplateCondition extends Parent {
  type: 'templateCondition';
  end: string;
  children: TemplateBranch[];
  data: ElementData;
}
export interface TemplateInlineBranch extends Parent {
  type: 'templateInlineBranch';
  tag: string;
  children: PhrasingContent[];
  data: ElementData;
}
/** A condition inside a sentence. */
export interface TemplateInlineCondition extends Parent {
  type: 'templateInlineCondition';
  end: string;
  children: TemplateInlineBranch[];
  data: ElementData;
}

declare module 'mdast' {
  interface BlockContentMap {
    templateCode: TemplateCode;
    templateIncludes: TemplateIncludes;
    templateIndent: TemplateIndent;
    templateCondition: TemplateCondition;
  }
  interface PhrasingContentMap {
    templateInlineTag: TemplateInlineTag;
    templateInlineCondition: TemplateInlineCondition;
  }
  interface RootContentMap {
    templateCode: TemplateCode;
    templateIncludes: TemplateIncludes;
    templateInclude: TemplateInclude;
    templateIndent: TemplateIndent;
    templateCondition: TemplateCondition;
    templateBranch: TemplateBranch;
    templateInlineTag: TemplateInlineTag;
    templateInlineCondition: TemplateInlineCondition;
    templateInlineBranch: TemplateInlineBranch;
  }
}

/** The tokens of a text that holds nothing else, or null. */
function tokensAlone(node: Nodes, tokens: readonly Token[]): Token[] | null {
  if (node.type !== 'paragraph') return null;
  const alone: Token[] = [];
  for (const child of node.children) {
    if (child.type !== 'text' || child.value.replace(MARKS, '').trim() !== '') return null;
    for (const { 1: id } of child.value.matchAll(MARKS)) alone.push(tokens[Number(id)]!);
  }
  const blocks = alone.every((token) => (
    ['code', 'include', 'indent', 'outdent'].includes(token.kind) || (token.kind === 'condition' && token.condition.block)
  ));
  return alone.length > 0 && blocks ? alone : null;
}

/** Puts template nodes in the place of the tokens in a tree parsed from a prepared text. */
export function restoreTemplates(tree: Root, source: string, tokens: readonly Token[]): void {
  const restore = (value: string) => value.replace(MARKS, (_found, id: string) => tokens[Number(id)]!.source);
  const isDynamic = (url: string) => [...url.matchAll(MARKS)].some(({ 1: id }) => tokens[Number(id)]!.kind !== 'text');

  const dynamicDefinitions = new Set<string>();
  visit(tree, 'definition', (node) => {
    if (isDynamic(node.url)) dynamicDefinitions.add(node.identifier);
  });

  function restoreFields(node: Nodes): void {
    // An unresolved template is display text, never a navigable or fetchable URL.
    // An undefined property is dropped from the rendered element, as `null` is.
    const inert = { hName: 'span', hProperties: { href: undefined } };
    if ('url' in node && isDynamic(node.url)) {
      node.url = '';
      if (node.type === 'link') node.data = inert;
    }
    if (node.type === 'linkReference' && dynamicDefinitions.has(node.identifier)) node.data = inert;
    const fields = node as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(fields)) if (typeof value === 'string') fields[name] = restore(value);
  }

  function arrange(parent: Parents): void {
    const items: (Nodes | Token)[] = [];
    for (const child of parent.children) {
      if (child.type === 'text') {
        let cursor = 0;
        for (const { 0: found, 1: id, index } of child.value.matchAll(MARKS)) {
          if (index > cursor) items.push({ type: 'text', value: child.value.slice(cursor, index) });
          items.push(tokens[Number(id)]!);
          cursor = index + found.length;
        }
        if (cursor < child.value.length) items.push({ type: 'text', value: child.value.slice(cursor) });
        continue;
      }
      const alone = tokensAlone(child, tokens);
      if (alone) { items.push(...alone); continue; }
      restoreFields(child);
      if ('children' in child) arrange(child);
      items.push(child);
    }
    parent.children = assemble(items, source, isPhrasing(parent)) as typeof parent.children;
  }
  arrange(tree);
}

function isPhrasing(parent: Parents): boolean {
  return ['paragraph', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link', 'linkReference'].includes(parent.type);
}

function branchOf(part: ConditionPart, test: string, tag: string, block: boolean): TemplateBranch | TemplateInlineBranch {
  const hProperties = { part, test };
  return block
    ? { type: 'templateBranch', tag, children: [], data: { hName: 'template-branch', hProperties } }
    : { type: 'templateInlineBranch', tag, children: [], data: { hName: 'template-inline-branch', hProperties } };
}

/** A tag that stands in text and not on its own. */
function inlineTag(tag: TemplateTag): TemplateInlineTag {
  const text = 'expression' in tag && tag.expression !== '' ? tag.expression : tag.source;
  return {
    type: 'templateInlineTag',
    value: tag.source,
    text,
    data: {
      ...('expression' in tag ? { hName: 'template-output', hProperties: { title: tag.source } } : { hName: 'code' }),
      hChildren: [{ type: 'text', value: text }],
    },
  };
}

/** One parent's children, with its tokens as nodes and the content between paired tokens inside them. */
function assemble(items: readonly (Nodes | Token)[], source: string, phrasing: boolean): Nodes[] {
  const found = new Map<Condition, number>();
  for (const item of items) {
    if ('kind' in item && item.kind === 'condition') found.set(item.condition, (found.get(item.condition) ?? 0) + 1);
  }
  type Container = TemplateIndent | TemplateCondition | TemplateInlineCondition;
  const root: Nodes[] = [];
  const stack: { container: Container | null; condition?: Condition; children: Nodes[] }[] = [{ container: null, children: root }];
  /** The run of code or includes that the next one of its kind joins. */
  let run: { node: TemplateCode | TemplateIncludes; start: number } | null = null;

  for (const item of items) {
    const { children } = stack.at(-1)!;
    const previous = children.at(-1);
    if ('type' in item || item.kind === 'text') {
      const node: Nodes = 'type' in item ? item : { type: 'text', value: item.source };
      if (node.type === 'text' && previous?.type === 'text') previous.value += node.value;
      else children.push(node);
      continue;
    }
    if (item.kind === 'fence') continue;
    if (item.kind === 'indent') {
      const container: TemplateIndent = { type: 'templateIndent', children: [], data: { hName: 'template-indent' } };
      children.push(container);
      stack.push({ container, children: container.children });
      continue;
    }
    if (item.kind === 'outdent') {
      if (stack.at(-1)!.container?.type === 'templateIndent') stack.pop();
      continue;
    }
    if (item.kind === 'condition' && found.get(item.condition) === item.condition.tags.length) {
      if (item.part === 'if') {
        const container = {
          type: item.condition.block ? 'templateCondition' : 'templateInlineCondition',
          end: '',
          children: [],
          data: { hName: item.condition.block ? 'template-condition' : 'span' },
        } as TemplateCondition | TemplateInlineCondition;
        children.push(container);
        stack.push({ container, condition: item.condition, children: [] });
      }
      while (stack.at(-1)!.condition !== item.condition) stack.pop();
      const frame = stack.at(-1)!;
      const container = frame.container as TemplateCondition | TemplateInlineCondition;
      if (item.part === 'end') {
        container.end = item.source;
        stack.pop();
        continue;
      }
      const branch = branchOf(item.part, item.test, item.source, item.condition.block);
      (container.children as (TemplateBranch | TemplateInlineBranch)[]).push(branch);
      frame.children = branch.children;
      continue;
    }
    if (phrasing) { children.push(inlineTag(item)); continue; }
    if (item.kind === 'include') {
      const include: TemplateInclude = {
        type: 'templateInclude', value: item.source, data: { hName: 'template-include', hProperties: { name: item.name }, hChildren: [] },
      };
      if (run && run.node === previous && run.node.type === 'templateIncludes') run.node.children.push(include);
      else {
        const node: TemplateIncludes = { type: 'templateIncludes', children: [include], data: { hName: 'template-includes' } };
        children.push(node);
        run = { node, start: item.start };
      }
      continue;
    }
    if (run && run.node === previous && run.node.type === 'templateCode') run.node.value = source.slice(run.start, item.end);
    else {
      const node: TemplateCode = { type: 'templateCode', value: item.source, data: { hName: 'template-code', hChildren: [] } };
      children.push(node);
      run = { node, start: item.start };
    }
    run.node.data.hProperties = { source: (run.node as TemplateCode).value };
  }
  return root;
}

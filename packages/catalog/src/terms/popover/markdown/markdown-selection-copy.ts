import type {
  BlockContent,
  Blockquote,
  Code,
  Content,
  DefinitionContent,
  Delete,
  Emphasis,
  Heading,
  Image,
  Link,
  List,
  ListItem,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Strong,
} from 'mdast';
import type { Plugin } from 'unified';
import {
  CHARACTER_LINK_PROTOCOL,
  LORE_LINK_PROTOCOL,
  SHARE_HIGHLIGHT_PROTOCOL,
  TERM_LINK_PROTOCOL,
} from './markdown-term-links';

const COPY_NODE_ID_ATTR = 'data-markdown-copy-node-id';
const BLOCK_SEPARATOR = '\n\n';
const LIST_ITEM_SEPARATOR = '\n';

type CopyableNode = Root | Content;

type CopyRange = {
  start: number;
  end: number;
};

type CopyNodeRecord = CopyRange & {
  node: CopyableNode;
};

export type MarkdownSelectionCopyState = {
  plugin: Plugin<[], Root, Root>;
  root: Root | null;
  nodesById: Map<string, CopyNodeRecord>;
  rangesByNode: WeakMap<CopyableNode, CopyRange>;
};

type HPropertiesData = NonNullable<CopyableNode['data']> & {
  hProperties?: Record<string, unknown>;
};

type SelectionPoint = {
  container: globalThis.Node;
  offset: number;
};

type ParentBlockContent = BlockContent | DefinitionContent;
type SerializableBlockContent = ParentBlockContent | ListItem;

function nodeData(node: CopyableNode): HPropertiesData {
  const data = (node.data ??= {}) as HPropertiesData;
  data.hProperties ??= {};
  return data;
}

function canAttachElementMetadata(node: CopyableNode): boolean {
  return (
    node.type === 'paragraph'
    || node.type === 'heading'
    || node.type === 'blockquote'
    || node.type === 'list'
    || node.type === 'listItem'
    || node.type === 'strong'
    || node.type === 'emphasis'
    || node.type === 'delete'
    || node.type === 'link'
    || node.type === 'inlineCode'
    || node.type === 'code'
    || node.type === 'break'
    || node.type === 'image'
  );
}

function childNodes(node: CopyableNode): CopyableNode[] {
  if ('children' in node && Array.isArray(node.children)) {
    return node.children as CopyableNode[];
  }
  return [];
}

function setNodeRange(state: MarkdownSelectionCopyState, node: CopyableNode, start: number, end: number) {
  state.rangesByNode.set(node, { start, end });
}

function assignInlineRanges(state: MarkdownSelectionCopyState, children: readonly PhrasingContent[], cursor: number): number {
  let nextCursor = cursor;
  for (const child of children) {
    nextCursor = assignRanges(state, child, nextCursor);
  }
  return nextCursor;
}

function assignBlockRanges(
  state: MarkdownSelectionCopyState,
  children: readonly SerializableBlockContent[],
  cursor: number,
  separator: string,
): number {
  let nextCursor = cursor;
  children.forEach((child, index) => {
    nextCursor = assignRanges(state, child, nextCursor);
    if (index < children.length - 1) {
      nextCursor += separator.length;
    }
  });
  return nextCursor;
}

function assignRanges(state: MarkdownSelectionCopyState, node: CopyableNode, cursor: number): number {
  const start = cursor;
  let end = cursor;

  switch (node.type) {
    case 'root':
      end = assignBlockRanges(state, node.children as SerializableBlockContent[], cursor, BLOCK_SEPARATOR);
      break;
    case 'paragraph':
    case 'heading':
    case 'strong':
    case 'emphasis':
    case 'delete':
    case 'link':
      end = assignInlineRanges(state, node.children as PhrasingContent[], cursor);
      break;
    case 'blockquote':
      end = assignBlockRanges(state, node.children as SerializableBlockContent[], cursor, BLOCK_SEPARATOR);
      break;
    case 'list':
      end = assignBlockRanges(state, node.children as SerializableBlockContent[], cursor, LIST_ITEM_SEPARATOR);
      break;
    case 'listItem':
      end = assignBlockRanges(state, node.children as SerializableBlockContent[], cursor, LIST_ITEM_SEPARATOR);
      break;
    case 'text':
    case 'inlineCode':
    case 'code':
      end = cursor + node.value.length;
      break;
    case 'break':
      end = cursor + 1;
      break;
    case 'image':
      end = cursor + (node.alt ?? '').length;
      break;
    default:
      end = assignInlineRanges(state, childNodes(node) as PhrasingContent[], cursor);
      break;
  }

  setNodeRange(state, node, start, end);
  return end;
}

function annotateTree(state: MarkdownSelectionCopyState, root: Root) {
  let nextId = 0;
  state.nodesById.clear();
  state.rangesByNode = new WeakMap<CopyableNode, CopyRange>();

  function annotate(node: CopyableNode) {
    if (node.type !== 'root' && canAttachElementMetadata(node)) {
      const id = `md-copy-${nextId}`;
      nextId += 1;
      nodeData(node).hProperties![COPY_NODE_ID_ATTR] = id;
    }

    for (const child of childNodes(node)) {
      annotate(child);
    }
  }

  annotate(root);
  assignRanges(state, root, 0);

  function indexNode(node: CopyableNode) {
    if (node.type !== 'root' && canAttachElementMetadata(node)) {
      const id = nodeData(node).hProperties?.[COPY_NODE_ID_ATTR];
      const range = state.rangesByNode.get(node);
      if (typeof id === 'string' && range) {
        state.nodesById.set(id, { node, ...range });
      }
    }

    for (const child of childNodes(node)) {
      indexNode(child);
    }
  }

  indexNode(root);
}

export function createMarkdownSelectionCopyState(): MarkdownSelectionCopyState {
  const state: MarkdownSelectionCopyState = {
    plugin: () => (tree) => {
      state.root = tree;
      annotateTree(state, tree);
      return tree;
    },
    root: null,
    nodesById: new Map<string, CopyNodeRecord>(),
    rangesByNode: new WeakMap<CopyableNode, CopyRange>(),
  };

  return state;
}

function nearestCopyElement(container: globalThis.Node, root: HTMLElement): HTMLElement | null {
  const element = container instanceof Element ? container : container.parentElement;
  const closest = element?.closest<HTMLElement>(`[${COPY_NODE_ID_ATTR}]`);
  return closest && root.contains(closest) ? closest : null;
}

function textOffsetWithinElement(element: HTMLElement, point: SelectionPoint): number | null {
  const ownerDocument = element.ownerDocument;
  const range = ownerDocument.createRange();
  try {
    range.selectNodeContents(element);
    range.setEnd(point.container, point.offset);
    return range.toString().length;
  } catch {
    return null;
  } finally {
    range.detach();
  }
}

function selectionPointCoordinate(
  state: MarkdownSelectionCopyState,
  root: HTMLElement,
  point: SelectionPoint,
): number | null {
  const element = nearestCopyElement(point.container, root);
  if (!element) return null;

  const id = element.getAttribute(COPY_NODE_ID_ATTR);
  if (!id) return null;

  const record = state.nodesById.get(id);
  if (!record) return null;

  const localOffset = textOffsetWithinElement(element, point);
  if (localOffset == null) return null;

  return Math.min(record.end, Math.max(record.start, record.start + localOffset));
}

function rangeOverlaps(range: CopyRange | undefined, start: number, end: number): range is CopyRange {
  return Boolean(range && range.end > start && range.start < end);
}

function generatedLinkUrl(url: string): boolean {
  return (
    url.startsWith(CHARACTER_LINK_PROTOCOL)
    || url.startsWith(LORE_LINK_PROTOCOL)
    || url.startsWith(TERM_LINK_PROTOCOL)
    || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL)
  );
}

function sliceTextValue(value: string, range: CopyRange, start: number, end: number): string {
  const sliceStart = Math.max(0, start - range.start);
  const sliceEnd = Math.min(value.length, end - range.start);
  return value.slice(sliceStart, sliceEnd);
}

function slicePhrasingChildren(
  state: MarkdownSelectionCopyState,
  children: readonly PhrasingContent[],
  start: number,
  end: number,
): PhrasingContent[] {
  return children.flatMap((child) => slicePhrasingContent(state, child, start, end));
}

function slicePhrasingContent(
  state: MarkdownSelectionCopyState,
  node: PhrasingContent,
  start: number,
  end: number,
): PhrasingContent[] {
  const range = state.rangesByNode.get(node);
  if (!rangeOverlaps(range, start, end)) return [];

  switch (node.type) {
    case 'text': {
      const value = sliceTextValue(node.value, range, start, end);
      return value ? [{ ...node, value }] : [];
    }
    case 'inlineCode': {
      const value = sliceTextValue(node.value, range, start, end);
      return value ? [{ ...node, value }] : [];
    }
    case 'break':
      return [{ ...node }];
    case 'strong': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      return children.length ? [{ ...node, children } satisfies Strong] : [];
    }
    case 'emphasis': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      return children.length ? [{ ...node, children } satisfies Emphasis] : [];
    }
    case 'delete': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      return children.length ? [{ ...node, children } satisfies Delete] : [];
    }
    case 'link': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      if (!children.length) return [];
      if (generatedLinkUrl(node.url)) return children;
      return [{ ...node, children } satisfies Link];
    }
    case 'image': {
      const alt = sliceTextValue(node.alt ?? '', range, start, end);
      return alt ? [{ ...node, alt } satisfies Image] : [];
    }
    default: {
      if ('children' in node && Array.isArray(node.children)) {
        return slicePhrasingChildren(state, node.children as PhrasingContent[], start, end);
      }
      return [];
    }
  }
}

function sliceBlockContent(
  state: MarkdownSelectionCopyState,
  node: SerializableBlockContent,
  start: number,
  end: number,
): SerializableBlockContent | null {
  const range = state.rangesByNode.get(node);
  if (!rangeOverlaps(range, start, end)) return null;

  switch (node.type) {
    case 'paragraph': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      return children.length ? { ...node, children } satisfies Paragraph : null;
    }
    case 'heading': {
      const children = slicePhrasingChildren(state, node.children, start, end);
      return children.length ? { ...node, children } satisfies Heading : null;
    }
    case 'code': {
      const value = sliceTextValue(node.value, range, start, end);
      return value ? { ...node, value } satisfies Code : null;
    }
    case 'blockquote': {
      const children = sliceBlockChildren(state, node.children as SerializableBlockContent[], start, end);
      return children.length ? { ...node, children: children as ParentBlockContent[] } satisfies Blockquote : null;
    }
    case 'list': {
      const children = sliceBlockChildren(state, node.children as SerializableBlockContent[], start, end) as ListItem[];
      return children.length ? { ...node, children } satisfies List : null;
    }
    case 'listItem': {
      const children = sliceBlockChildren(state, node.children as SerializableBlockContent[], start, end);
      return children.length ? { ...node, children: children as ParentBlockContent[] } satisfies ListItem : null;
    }
    default:
      return null;
  }
}

function sliceBlockChildren(
  state: MarkdownSelectionCopyState,
  children: readonly SerializableBlockContent[],
  start: number,
  end: number,
): SerializableBlockContent[] {
  return children
    .map((child) => sliceBlockContent(state, child, start, end))
    .filter((child): child is SerializableBlockContent => Boolean(child));
}

function sliceRoot(state: MarkdownSelectionCopyState, start: number, end: number): Root | null {
  const root = state.root;
  if (!root) return null;

  const children = sliceBlockChildren(state, root.children as SerializableBlockContent[], start, end) as RootContent[];
  if (!children.length) return null;

  return { ...root, children };
}

function fenceFor(value: string): string {
  const longestRun = value.match(/`+/g)?.reduce((max, run) => Math.max(max, run.length), 0) ?? 0;
  return '`'.repeat(Math.max(3, longestRun + 1));
}

function wrapInlineCode(value: string): string {
  const fence = '`'.repeat(value.includes('`') ? 2 : 1);
  const needsPadding = value.startsWith(' ') || value.endsWith(' ') || value.includes('`');
  return needsPadding ? `${fence} ${value} ${fence}` : `${fence}${value}${fence}`;
}

function serializeLink(node: Link): string {
  const label = serializeInline(node.children);
  const title = node.title ? ` "${node.title.replace(/"/g, '\\"')}"` : '';
  return `[${label}](${node.url}${title})`;
}

function serializeInline(children: readonly PhrasingContent[]): string {
  return children.map((child) => {
    switch (child.type) {
      case 'text':
        return child.value;
      case 'inlineCode':
        return wrapInlineCode(child.value);
      case 'break':
        return '\n';
      case 'strong':
        return `**${serializeInline(child.children)}**`;
      case 'emphasis':
        return `*${serializeInline(child.children)}*`;
      case 'delete':
        return `~~${serializeInline(child.children)}~~`;
      case 'link':
        return generatedLinkUrl(child.url) ? serializeInline(child.children) : serializeLink(child);
      case 'image':
        return child.url ? `![${child.alt ?? ''}](${child.url})` : (child.alt ?? '');
      default:
        return 'children' in child && Array.isArray(child.children)
          ? serializeInline(child.children as PhrasingContent[])
          : '';
    }
  }).join('');
}

function indentContinuation(text: string, prefixLength: number): string {
  const indent = ' '.repeat(prefixLength);
  return text.split('\n').map((line, index) => (index === 0 ? line : `${indent}${line}`)).join('\n');
}

function serializeListItem(node: ListItem, marker: string): string {
  const body = serializeBlocks(node.children as SerializableBlockContent[], LIST_ITEM_SEPARATOR);
  return `${marker}${indentContinuation(body, marker.length)}`;
}

function serializeBlocks(children: readonly SerializableBlockContent[], separator = BLOCK_SEPARATOR): string {
  return children.map((child, index) => serializeBlock(child, index)).filter(Boolean).join(separator);
}

function serializeBlock(node: SerializableBlockContent, index = 0): string {
  switch (node.type) {
    case 'paragraph':
      return serializeInline(node.children);
    case 'heading':
      return `${'#'.repeat(node.depth)} ${serializeInline(node.children)}`;
    case 'code': {
      const fence = fenceFor(node.value);
      const info = [node.lang, node.meta].filter(Boolean).join(' ');
      return `${fence}${info}\n${node.value}\n${fence}`;
    }
    case 'blockquote':
      return serializeBlocks(node.children as SerializableBlockContent[])
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    case 'list': {
      const start = node.start ?? 1;
      return (node.children as ListItem[]).map((item, itemIndex) => {
        const marker = node.ordered ? `${start + itemIndex}. ` : '- ';
        return serializeListItem(item, marker);
      }).join('\n');
    }
    case 'listItem':
      return serializeListItem(node, `${index + 1}. `);
    case 'thematicBreak':
      return '---';
    default:
      return '';
  }
}

function serializeRoot(root: Root): string {
  return serializeBlocks(root.children as SerializableBlockContent[]).trim();
}

function canHandleSelection(selection: Selection, root: HTMLElement): boolean {
  if (selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  const commonAncestor = range.commonAncestorContainer;
  return root.contains(commonAncestor instanceof Element ? commonAncestor : commonAncestor.parentElement);
}

export function copyMarkdownSelectionToClipboard({
  event,
  root,
  state,
}: {
  event: ClipboardEvent;
  root: HTMLElement | null;
  state: MarkdownSelectionCopyState;
}): boolean {
  if (!root || !event.clipboardData) return false;

  const selection = root.ownerDocument.defaultView?.getSelection();
  if (!selection || !canHandleSelection(selection, root)) return false;

  const range = selection.getRangeAt(0);
  const start = selectionPointCoordinate(state, root, {
    container: range.startContainer,
    offset: range.startOffset,
  });
  const end = selectionPointCoordinate(state, root, {
    container: range.endContainer,
    offset: range.endOffset,
  });
  if (start == null || end == null || start === end) return false;

  const markdownRoot = sliceRoot(state, Math.min(start, end), Math.max(start, end));
  if (!markdownRoot) return false;

  const markdown = serializeRoot(markdownRoot);
  if (!markdown) return false;

  event.preventDefault();
  event.clipboardData.setData('text/plain', markdown);
  event.clipboardData.setData('text/markdown', markdown);
  return true;
}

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
import type {
  TemplateBranch,
  TemplateCode,
  TemplateCondition,
  TemplateInclude,
  TemplateIncludes,
  TemplateInlineBranch,
  TemplateInlineCondition,
  TemplateInlineTag,
} from '@daoyuan/content/template-markdown';
import { isGeneratedLinkUrl } from './markdown-term-links';

/** Marks words a template's view adds to the author's text. */
const TEMPLATE_LABEL_SELECTOR = '[data-template-label]';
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
    || node.type === 'templateIncludes'
    || node.type === 'templateBranch'
    || node.type === 'templateInlineBranch'
    || isTemplateTag(node)
  );
}

/** Template code copies as written, and whole. */
function isTemplateTag(node: CopyableNode): node is TemplateCode | TemplateInclude | TemplateInlineTag {
  return node.type === 'templateCode' || node.type === 'templateInclude' || node.type === 'templateInlineTag';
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
    case 'templateCode':
    case 'templateInclude':
      end = cursor + node.value.length;
      break;
    case 'templateInlineTag':
      end = cursor + node.text.length;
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
    if (!element.querySelector(TEMPLATE_LABEL_SELECTOR)) return range.toString().length;
    const content = range.cloneContents();
    content.querySelectorAll(TEMPLATE_LABEL_SELECTOR).forEach((label) => label.remove());
    return content.textContent.length;
  } catch {
    // The page changed under the selection, so its point has no offset here.
    return null;
  } finally {
    range.detach();
  }
}

/** Whether a selection that starts or ends at `point` holds none of what `element` shows. */
function touchesEdge(element: HTMLElement, point: SelectionPoint, edge: 'start' | 'end'): boolean {
  const range = element.ownerDocument.createRange();
  try {
    range.selectNodeContents(element);
    if (edge === 'start') range.setStart(point.container, point.offset);
    else range.setEnd(point.container, point.offset);
    return range.toString() === '';
  } finally {
    range.detach();
  }
}

function selectionPointCoordinate(
  state: MarkdownSelectionCopyState,
  root: HTMLElement,
  point: SelectionPoint,
  edge: 'start' | 'end',
): number | null {
  const element = nearestCopyElement(point.container, root);
  if (!element) return null;

  const id = element.getAttribute(COPY_NODE_ID_ATTR);
  if (!id) return null;

  const record = state.nodesById.get(id);
  if (!record) return null;
  if (isTemplateTag(record.node)) {
    // A selection that only touches a tag, as a triple-click on the text before it does, leaves the tag out.
    return touchesEdge(element, point, edge) ? record[edge === 'start' ? 'end' : 'start'] : record[edge];
  }

  const localOffset = textOffsetWithinElement(element, point);
  if (localOffset == null) return null;

  return Math.min(record.end, Math.max(record.start, record.start + localOffset));
}

function sliceRoot(state: MarkdownSelectionCopyState, selection: CopyRange): Root | null {
  const root = state.root;
  if (!root) return null;

  function overlapping(node: CopyableNode): CopyRange | undefined {
    const range = state.rangesByNode.get(node);
    return range && range.end > selection.start && range.start < selection.end ? range : undefined;
  }

  function sliceText(value: string, range: CopyRange): string {
    return value.slice(
      Math.max(0, selection.start - range.start),
      Math.min(value.length, selection.end - range.start),
    );
  }

  /** A condition's own tags are part of a selection that covers it and reaches further. */
  function coversCondition({ start, end }: CopyRange): boolean {
    return selection.start <= start && selection.end >= end && (selection.start < start || selection.end > end);
  }

  function slicePhrasingChildren(children: readonly PhrasingContent[]): PhrasingContent[] {
    return children.flatMap(slicePhrasingContent);
  }

  function slicePhrasingContent(node: PhrasingContent): PhrasingContent[] {
    const range = overlapping(node);
    if (!range) return [];

    switch (node.type) {
      case 'text': {
        const value = sliceText(node.value, range);
        return value ? [{ ...node, value }] : [];
      }
      case 'inlineCode': {
        const value = sliceText(node.value, range);
        return value ? [{ ...node, value }] : [];
      }
      case 'break':
      case 'templateInlineTag':
        return [{ ...node }];
      case 'templateInlineCondition': {
        const branches = node.children.map((branch): TemplateInlineBranch => (
          { ...branch, children: slicePhrasingChildren(branch.children) }
        ));
        return coversCondition(range)
          ? [{ ...node, children: branches } satisfies TemplateInlineCondition]
          : branches.flatMap(({ children }) => children);
      }
      case 'strong': {
        const children = slicePhrasingChildren(node.children);
        return children.length ? [{ ...node, children } satisfies Strong] : [];
      }
      case 'emphasis': {
        const children = slicePhrasingChildren(node.children);
        return children.length ? [{ ...node, children } satisfies Emphasis] : [];
      }
      case 'delete': {
        const children = slicePhrasingChildren(node.children);
        return children.length ? [{ ...node, children } satisfies Delete] : [];
      }
      case 'link': {
        const children = slicePhrasingChildren(node.children);
        if (!children.length) return [];
        if (isGeneratedLinkUrl(node.url)) return children;
        return [{ ...node, children } satisfies Link];
      }
      case 'image': {
        const alt = sliceText(node.alt ?? '', range);
        return alt ? [{ ...node, alt } satisfies Image] : [];
      }
      default: {
        if ('children' in node && Array.isArray(node.children)) {
          return slicePhrasingChildren(node.children as PhrasingContent[]);
        }
        return [];
      }
    }
  }

  function sliceBlockContent(node: SerializableBlockContent): SerializableBlockContent[] {
    const range = overlapping(node);
    if (!range) return [];

    switch (node.type) {
      case 'paragraph': {
        const children = slicePhrasingChildren(node.children);
        return children.length ? [{ ...node, children } satisfies Paragraph] : [];
      }
      case 'heading': {
        const children = slicePhrasingChildren(node.children);
        return children.length ? [{ ...node, children } satisfies Heading] : [];
      }
      case 'code': {
        const value = sliceText(node.value, range);
        return value ? [{ ...node, value } satisfies Code] : [];
      }
      case 'blockquote': {
        const children = sliceBlockChildren(node.children as SerializableBlockContent[]);
        return children.length ? [{ ...node, children: children as ParentBlockContent[] } satisfies Blockquote] : [];
      }
      case 'list': {
        const children = sliceBlockChildren(node.children as SerializableBlockContent[]) as ListItem[];
        return children.length ? [{ ...node, children } satisfies List] : [];
      }
      case 'listItem': {
        const children = sliceBlockChildren(node.children as SerializableBlockContent[]);
        return children.length ? [{ ...node, children: children as ParentBlockContent[] } satisfies ListItem] : [];
      }
      case 'templateCode':
        return [node];
      case 'templateIncludes':
        return [{ ...node, children: node.children.filter(overlapping) } satisfies TemplateIncludes];
      case 'templateIndent':
        return sliceBlockChildren(node.children);
      case 'templateCondition': {
        const branches = node.children.map((branch): TemplateBranch => (
          { ...branch, children: sliceBlockChildren(branch.children) as ParentBlockContent[] }
        ));
        return coversCondition(range)
          ? [{ ...node, children: branches } satisfies TemplateCondition]
          : branches.flatMap(({ children }) => children);
      }
      default:
        return [];
    }
  }

  function sliceBlockChildren(
    children: readonly SerializableBlockContent[],
  ): SerializableBlockContent[] {
    return children.flatMap(sliceBlockContent);
  }

  const children = sliceBlockChildren(root.children as SerializableBlockContent[]) as RootContent[];
  return children.length ? { ...root, children } : null;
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
      case 'templateInlineTag':
        return child.value;
      case 'templateInlineCondition':
        return child.children.map(({ tag, children: content }) => tag + serializeInline(content)).join('') + child.end;
      case 'break':
        return '\n';
      case 'strong':
        return `**${serializeInline(child.children)}**`;
      case 'emphasis':
        return `*${serializeInline(child.children)}*`;
      case 'delete':
        return `~~${serializeInline(child.children)}~~`;
      case 'link':
        return isGeneratedLinkUrl(child.url) ? serializeInline(child.children) : serializeLink(child);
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
    case 'templateCode':
      return node.value;
    case 'templateIncludes':
      return node.children.map(({ value }) => value).join('\n');
    case 'templateCondition':
      return [
        ...node.children.flatMap(({ tag, children }) => [tag, serializeBlocks(children)]),
        node.end,
      ].filter(Boolean).join('\n');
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
  }, 'start');
  const end = selectionPointCoordinate(state, root, {
    container: range.endContainer,
    offset: range.endOffset,
  }, 'end');
  if (start == null || end == null || start === end) return false;

  const markdownRoot = sliceRoot(state, { start: Math.min(start, end), end: Math.max(start, end) });
  if (!markdownRoot) return false;

  const markdown = serializeRoot(markdownRoot);
  if (!markdown) return false;

  event.preventDefault();
  event.clipboardData.setData('text/plain', markdown);
  event.clipboardData.setData('text/markdown', markdown);
  return true;
}

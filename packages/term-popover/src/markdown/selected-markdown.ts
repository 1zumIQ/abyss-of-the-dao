import { COPY_ATTRIBUTES } from '@daoyuan/term-popover/body/copy-attributes';

/** What the page adds to the author's text: a template's labels, a share's button and the marks of footnotes. */
const ADDED = '[data-template-label], button, sup, section[data-footnotes]';
const BLOCKS = new Set([
  'BLOCKQUOTE', 'DETAILS', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'OL', 'P', 'PRE', 'TABLE', 'UL',
]);
const BLOCK_SEPARATOR = '\n\n';

const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE;
const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE;

function authorTexts(root: Node): Text[] {
  if (isText(root)) return [root];
  if (!isElement(root) || root.matches(ADDED)) return [];
  return [...root.childNodes].flatMap(authorTexts);
}

function selectedText(node: Text, range: Range): string {
  if (!range.intersectsNode(node)) return '';
  return node.data.slice(
    node === range.startContainer ? range.startOffset : 0,
    node === range.endContainer ? range.endOffset : undefined,
  );
}

const plainText = (root: Node, range: Range) => authorTexts(root).map((text) => selectedText(text, range)).join('');

/** Template code copies as written, unless the selection only touches it. */
function tagMarkdown(node: Element, range: Range): string {
  return plainText(node, range) && node.getAttribute(COPY_ATTRIBUTES.tag)!;
}

/** A condition's own tags are part of a selection that covers it and reaches further. */
function reachesPast(condition: Element, range: Range): boolean {
  return !condition.contains(range.commonAncestorContainer)
    && authorTexts(condition).every((text) => selectedText(text, range) === text.data);
}

/** Text around formatted content, or nothing when none of it is selected. */
const wrap = (before: string, content: string, after = before) => (content ? before + content + after : '');

function wrapInlineCode(value: string): string {
  if (!value) return '';
  const fence = value.includes('`') ? '``' : '`';
  const padding = value.startsWith(' ') || value.endsWith(' ') || value.includes('`') ? ' ' : '';
  return fence + padding + value + padding + fence;
}

function wrapCodeBlock(value: string, info: string): string {
  const longestRun = Math.max(0, ...(value.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return value && `${fence}${info}\n${value}\n${fence}`;
}

function inlineMarkdown(node: Node, range: Range): string {
  if (isText(node)) {
    const text = selectedText(node, range);
    // The renderer puts a line end after each `<br>`, which the break itself already copies.
    return node.previousSibling?.nodeName === 'BR' ? text.replace(/^\n/, '') : text;
  }
  if (!isElement(node) || node.matches(ADDED)) return '';
  if (node.hasAttribute(COPY_ATTRIBUTES.tag)) return tagMarkdown(node, range);

  const detail = node.getAttribute(COPY_ATTRIBUTES.detail);
  switch (node.tagName) {
    case 'BR': return range.intersectsNode(node) ? '\n' : '';
    case 'IMG': return range.intersectsNode(node) ? imageMarkdown(node.getAttribute('alt') ?? '', detail) : '';
    case 'CODE': return wrapInlineCode(plainText(node, range));
    default:
  }
  const content = [...node.childNodes].map((child) => inlineMarkdown(child, range)).join('');
  switch (node.tagName) {
    case 'STRONG': return wrap('**', content);
    case 'EM': return wrap('*', content);
    case 'DEL': return wrap('~~', content);
    case 'A': return detail === null ? content : wrap('[', content, `](${detail})`);
    default:
  }
  const open = node.getAttribute(COPY_ATTRIBUTES.open);
  const close = node.getAttribute(COPY_ATTRIBUTES.close);
  return (open && reachesPast(node.parentElement!, range) ? open : '')
    + content
    + (close && reachesPast(node, range) ? close : '');
}

const imageMarkdown = (alt: string, url: string | null) => (url ? `![${alt}](${url})` : alt);

function listMarkdown(list: Element, range: Range): string {
  const isOrdered = list.tagName === 'OL';
  const start = Number(list.getAttribute('start') ?? 1);
  return [...list.children]
    .map((item) => {
      const isTag = item.hasAttribute(COPY_ATTRIBUTES.tag);
      return { isTag, body: isTag ? tagMarkdown(item, range) : blocks(item, range).join('\n') };
    })
    .filter(({ body }) => body)
    .map(({ body, isTag }, index) => {
      if (isTag) return body;
      const marker = isOrdered ? `${start + index}. ` : '- ';
      return marker + body.replaceAll('\n', `\n${' '.repeat(marker.length)}`);
    })
    .join('\n');
}

function tableMarkdown(table: Element, range: Range): string {
  const rows = [...table.querySelectorAll('tr')].filter((row) => plainText(row, range));
  return rows.flatMap((row, index) => {
    const cells = [...row.children].map((cell) => (
      [...cell.childNodes].map((child) => inlineMarkdown(child, range)).join('').trim().replaceAll('|', '\\|')
    ));
    const line = `| ${cells.join(' | ')} |`;
    return index === 0 ? [line, `|${' --- |'.repeat(cells.length)}`] : [line];
  }).join('\n');
}

function blockMarkdown(node: Element, range: Range): string[] {
  if (node.matches(ADDED)) return [];
  if (node.hasAttribute(COPY_ATTRIBUTES.tag)) return [tagMarkdown(node, range)];

  switch (node.tagName) {
    case 'HR': return range.intersectsNode(node) ? ['---'] : [];
    case 'UL':
    case 'OL': return [listMarkdown(node, range)];
    case 'TABLE': return [tableMarkdown(node, range)];
    case 'PRE': {
      const code = node.querySelector('code');
      const text = plainText(node, range).replace(/\n$/, '');
      return [code ? wrapCodeBlock(text, code.getAttribute(COPY_ATTRIBUTES.detail) ?? '') : text];
    }
    case 'BLOCKQUOTE': {
      const quoted = blocks(node, range).join(BLOCK_SEPARATOR);
      return quoted ? [quoted.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')] : [];
    }
    case 'P': return inlineBlock([...node.childNodes], range);
    case 'DIV': {
      const close = node.getAttribute(COPY_ATTRIBUTES.close);
      if (close === null || !reachesPast(node, range)) return blocks(node, range);
      const branches = [...node.children].flatMap((branch) => (
        [branch.getAttribute(COPY_ATTRIBUTES.open) ?? '', blocks(branch, range).join(BLOCK_SEPARATOR)]
      ));
      return [[...branches, close].filter(Boolean).join('\n')];
    }
    default: {
      const depth = Number(node.getAttribute(COPY_ATTRIBUTES.detail));
      return inlineBlock([...node.childNodes], range).map((text) => `${'#'.repeat(depth)} ${text}`);
    }
  }
}

function inlineBlock(nodes: readonly Node[], range: Range): string[] {
  const text = nodes.map((node) => inlineMarkdown(node, range)).join('').replace(/^[ \n]+|[ \n]+$/g, '');
  return text ? [text] : [];
}

/** The selected blocks of an element. A tight list's item holds its text without a paragraph. */
function blocks(parent: Element, range: Range): string[] {
  const found: string[] = [];
  let inline: Node[] = [];
  const endInline = () => {
    found.push(...inlineBlock(inline, range));
    inline = [];
  };
  for (const node of parent.childNodes) {
    if (isElement(node) && BLOCKS.has(node.tagName)) {
      endInline();
      found.push(...blockMarkdown(node, range));
    } else inline.push(node);
  }
  endInline();
  return found.filter(Boolean);
}

/** The Markdown of the passage selected in a rendered body, or nothing when the browser's own copy serves it. */
export function selectedMarkdown(root: Element, selection: Selection | null): string {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return '';
  const range = selection.getRangeAt(0);
  const ancestor = range.commonAncestorContainer;
  // Some words of a table are no table.
  const element = isElement(ancestor) ? ancestor : ancestor.parentElement;
  if (!root.contains(ancestor) || element?.closest('table')) return '';
  return blocks(root, range).join(BLOCK_SEPARATOR).trim();
}

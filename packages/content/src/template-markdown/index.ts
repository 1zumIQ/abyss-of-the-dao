import type { Root } from 'mdast';
import remarkParse from 'remark-parse';
import { unified, type PluggableList } from 'unified';
import { visit } from 'unist-util-visit';

declare module 'mdast' {
  /** The Markdown delimiters for a display-only template node are synthetic. */
  interface CodeData {
    daoyuanTemplateSource?: true;
  }
  interface InlineCodeData {
    daoyuanTemplateSource?: true;
  }
}

const parser = unified().use(remarkParse);

/** Protect template syntax before Markdown parses pipes, backticks or HTML.
 * Only the display source changes; template JavaScript is never evaluated. */
export function prepareTemplateMarkdown(source: string): {
  source: string;
  remarkPlugins: PluggableList;
} {
  if (!source.includes('<%') && !source.includes('@@')) return { source, remarkPlugins: [] };
  const codeRanges: { start: number; end: number }[] = [];
  visit(parser.parse(source), ['code', 'inlineCode'], (node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start !== undefined && end !== undefined) codeRanges.push({ start, end });
  });
  codeRanges.sort((a, b) => a.start - b.start);
  let prefix = 'DAOYUANTEMPLATE';
  while (source.includes(prefix)) prefix += 'X';
  const values = new Map<string, string>();
  const pattern = /<%|^[\t ]*(?:>[\t ]*)*@@[a-zA-Z][^\r\n]*/gm;
  let result = '';
  let cursor = 0;
  let codeIndex = 0;
  let noClosingTagAfter = Infinity;
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const directive = match[0] !== '<%';
    const start = match.index + (directive ? match[0].indexOf('@@') : 0);
    while (codeRanges[codeIndex] && codeRanges[codeIndex]!.end <= start) codeIndex += 1;
    const code = codeRanges[codeIndex];
    // A code span that opens inside an earlier template is template text, not code.
    if (code && code.start <= start && code.start >= cursor) { pattern.lastIndex = code.end; continue; }
    let end = pattern.lastIndex;
    if (!directive) {
      const close = start >= noClosingTagAfter ? -1 : source.indexOf('%>', start + 2);
      if (close < 0) {
        noClosingTagAfter = start;
        const lineEnd = source.indexOf('\n', start);
        end = lineEnd < 0 ? source.length : lineEnd;
      } else end = close + 2;
    }
    pattern.lastIndex = end;
    const value = source.slice(start, end);
    const id = `${prefix}${values.size}END`;
    values.set(id, value);
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = source.indexOf('\n', end);
    const indentation = source.slice(lineStart, start);
    const standalone = /^[\t ]*(?:>[\t ]*)*$/.test(indentation)
      && source.slice(end, lineEnd < 0 ? source.length : lineEnd).trim() === '';
    const replacement = standalone
      ? `\n${indentation}\n${indentation}\`\`\`${directive ? 'tavern' : 'ejs'}-template\n${indentation}${id}\n${indentation}\`\`\`\n${indentation}\n${indentation}`
      : `\`${id}\``;
    result += source.slice(cursor, start) + replacement;
    cursor = end;
  }
  if (!values.size) return { source, remarkPlugins: [] };
  const placeholder = new RegExp(`\`?(${prefix}\\d+END)\`?`, 'g');
  const restore = (value: string) => value.replace(placeholder, (_match, id: string) => values.get(id) ?? id);
  function restoreTemplateCode() {
    return (tree: Root) => {
      const dynamicDefinitions = new Set<string>();
      visit(tree, 'definition', (node) => {
        if (node.url.includes(prefix)) dynamicDefinitions.add(node.identifier);
      });
      visit(tree, (node) => {
        if ((node.type === 'code' || node.type === 'inlineCode') && node.value.includes(prefix)) {
          (node.data ??= {}).daoyuanTemplateSource = true;
        }
        if ('value' in node && typeof node.value === 'string') node.value = restore(node.value);
        if (node.type === 'image' || node.type === 'imageReference') node.alt = node.alt ? restore(node.alt) : node.alt;
        if (node.type === 'image' || node.type === 'link' || node.type === 'definition') {
          // An unresolved template is display text, never a navigable/fetchable URL.
          if (node.url.includes(prefix)) {
            node.url = '';
            // An undefined property is dropped from the rendered element, as `null` is.
            if (node.type === 'link') node.data = { hName: 'span', hProperties: { href: undefined } };
          }
          if (node.title) node.title = restore(node.title);
        }
        if (node.type === 'linkReference' && dynamicDefinitions.has(node.identifier)) {
          node.data = { hName: 'span', hProperties: { href: undefined } };
        }
      });
    };
  }
  return { source: result + source.slice(cursor), remarkPlugins: [restoreTemplateCode] };
}

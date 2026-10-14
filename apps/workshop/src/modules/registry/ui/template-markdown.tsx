'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import type { Root } from 'mdast';
import type { ComponentProps } from 'react';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import type { MarkdownRemarkPlugins } from '@daoyuan/ui/markdown';

import './template-markdown.css';

const parser = unified().use(remarkParse);

/** Protect template syntax before Markdown parses pipes, backticks or HTML.
 * Only the display source changes; template JavaScript is never evaluated. */
export function prepareTemplateMarkdown(source: string): {
  source: string;
  remarkPlugins: MarkdownRemarkPlugins;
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
    if (code && code.start <= start) { pattern.lastIndex = code.end; continue; }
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
        if ('value' in node && typeof node.value === 'string') node.value = restore(node.value);
        if (node.type === 'image' || node.type === 'imageReference') node.alt = node.alt ? restore(node.alt) : node.alt;
        if (node.type === 'image' || node.type === 'link' || node.type === 'definition') {
          // An unresolved template is display text, never a navigable/fetchable URL.
          if (node.url.includes(prefix)) {
            node.url = '';
            if (node.type === 'link') node.data = { hName: 'span', hProperties: { href: null } };
          }
          if (node.title) node.title = restore(node.title);
        }
        if (node.type === 'linkReference' && dynamicDefinitions.has(node.identifier)) {
          node.data = { hName: 'span', hProperties: { href: null } };
        }
      });
    };
  }
  return { source: result + source.slice(cursor), remarkPlugins: [restoreTemplateCode] };
}

export function TemplateCodeBlock({ children, node, ...props }: ComponentProps<'pre'> & {
  node?: { children: { type: string; properties?: { className?: unknown } }[] };
}) {
  const t = useTranslations(registryMessages);
  const classes = node?.children.find((child) => child.type === 'element')?.properties?.className;
  const label = Array.isArray(classes) && classes.includes('language-ejs-template') ? t("ejs_template_code")
    : Array.isArray(classes) && classes.includes('language-tavern-template') ? t("tavern_template_directives") : null;
  const code = <pre {...props}>{children}</pre>;
  return label ? (
    <details className="c-template-markdown">
      <summary className="c-template-markdown__summary">
        <span>{label}</span><span className="c-template-markdown__hint">{t("actual_results_depend_on_tavern")}</span>
      </summary>
      {code}
    </details>
  ) : code;
}

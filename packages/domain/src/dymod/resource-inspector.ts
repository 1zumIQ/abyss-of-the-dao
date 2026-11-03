import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import postcss from 'postcss';
import valueParser, {
  type FunctionNode,
  type Node as CssValueNode,
} from 'postcss-value-parser';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import { forEachMarkdownSegment } from './markdown-segments';

export type WorkshopResourceReferenceTextRange = Readonly<{
  start: Readonly<{ line: number; column: number }>;
  end: Readonly<{ line: number; column: number }>;
}>;

export type WorkshopMarkdownResourceInspection = Readonly<{
  references: readonly Readonly<{
    kind: 'link' | 'image';
    destination: string;
    textRange?: WorkshopResourceReferenceTextRange;
  }>[];
  rawHtmlRanges: readonly WorkshopResourceReferenceTextRange[];
}>;

export type WorkshopCssResourceInspection = Readonly<{
  references: readonly Readonly<{
    destination: string | null;
    textRange?: WorkshopResourceReferenceTextRange;
  }>[];
  importRanges: readonly WorkshopResourceReferenceTextRange[];
}>;

function unwrapDefaultExport<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null && 'default' in value) {
    return (value as { readonly default: Value }).default;
  }
  return value;
}

const markdownProcessor = unified()
  .use(unwrapDefaultExport(remarkParse))
  .use(unwrapDefaultExport(remarkGfm));

/** Every CommonMark resource/HTML or GFM autolink needs one of these characters. */
export function mayHaveWorkshopMarkdownResources(source: string): boolean {
  return /[\[<:@.]/u.test(source);
}

function markdownRange(
  position: Nodes['position'],
  lineOffset: number,
): WorkshopResourceReferenceTextRange | undefined {
  if (!position) return undefined;
  return {
    start: { line: position.start.line + lineOffset, column: position.start.column },
    end: { line: position.end.line + lineOffset, column: position.end.column },
  };
}

export function inspectWorkshopMarkdownResources(
  source: string,
): WorkshopMarkdownResourceInspection {
  if (!mayHaveWorkshopMarkdownResources(source)) {
    return Object.freeze({ references: Object.freeze([]), rawHtmlRanges: Object.freeze([]) });
  }
  const references:
    WorkshopMarkdownResourceInspection['references'][number][] = [];
  const rawHtmlRanges: WorkshopResourceReferenceTextRange[] = [];
  forEachMarkdownSegment(
    source,
    (segment) => markdownProcessor.parse(segment) as Root,
    ({ tree, lineOffset }) => {
      const getDefinition = definitions(tree);
      visit(tree, (node: Nodes) => {
        if (node.type === 'link' || node.type === 'image') {
          const textRange = markdownRange(node.position, lineOffset);
          references.push({
            kind: node.type,
            destination: node.url,
            ...(textRange === undefined ? {} : { textRange }),
          });
          return;
        }
        if (node.type === 'linkReference' || node.type === 'imageReference') {
          const definition = getDefinition(node.identifier);
          if (!definition) return;
          const textRange = markdownRange(node.position, lineOffset);
          references.push({
            kind: node.type === 'linkReference' ? 'link' : 'image',
            destination: definition.url,
            ...(textRange === undefined ? {} : { textRange }),
          });
          return;
        }
        if (node.type === 'html') {
          const textRange = markdownRange(node.position, lineOffset);
          if (textRange) rawHtmlRanges.push(textRange);
        }
      });
    },
  );
  return Object.freeze({
    references: Object.freeze(references),
    rawHtmlRanges: Object.freeze(rawHtmlRanges),
  });
}

function assertPlainFunctionIdentifier(node: FunctionNode): void {
  if (node.value.includes('\\') || node.unclosed) {
    throw new TypeError('Workshop CSS resource syntax is unsupported');
  }
}

function assertClosedValueNode(node: CssValueNode): void {
  if ('unclosed' in node && node.unclosed) {
    throw new TypeError('Workshop CSS resource syntax is unsupported');
  }
}

type CssDestination = Readonly<{ value: string | null }>;

function functionArgumentDestination(node: FunctionNode): CssDestination {
  if (node.nodes.length === 0) return { value: '' };
  if (node.nodes.length === 1) {
    const destination = node.nodes[0];
    if (destination?.type === 'string' || destination?.type === 'word') {
      if (destination.type === 'word' && /[()]/u.test(destination.value)) {
        return { value: null };
      }
      if ('unclosed' in destination && destination.unclosed) {
        throw new TypeError('Workshop CSS resource syntax is unsupported');
      }
      return { value: destination.value };
    }
    return { value: null };
  }
  const contiguous = node.nodes.every((child, index, nodes) => (
    (child.type === 'word' || child.type === 'div')
    && (child.type !== 'div' || (child.before === '' && child.after === ''))
    && (index === 0 || nodes[index - 1]?.sourceEndIndex === child.sourceIndex)
  ));
  return contiguous
    ? { value: valueParser.stringify(node.nodes) }
    : { value: null };
}

function cssDestinations(node: FunctionNode): readonly CssDestination[] {
  const name = node.value.toLowerCase();
  if (name === 'url' || name === 'src') {
    return [functionArgumentDestination(node)];
  }
  if (
    name === 'image'
    || name === 'image-set'
    || name === '-webkit-image-set'
  ) {
    return node.nodes
      .filter((child) => child.type === 'string')
      .map((child) => ({ value: child.value }));
  }
  return [];
}

const dynamicFunctions = new Set(['attr', 'env', 'var']);

function inspectCssValue(
  source: string,
  dynamicAllowed: boolean,
  onDestination: (destination: CssDestination) => void,
  onUnresolvedDynamic: () => void,
): void {
  valueParser(source).walk((node) => {
    assertClosedValueNode(node);
    if (node.type !== 'function') return;
    assertPlainFunctionIdentifier(node);
    cssDestinations(node).forEach(onDestination);
    if (!dynamicAllowed && dynamicFunctions.has(node.value.toLowerCase())) {
      onUnresolvedDynamic();
      return false;
    }
    if (
      node.value.toLowerCase() === 'url'
      || node.value.toLowerCase() === 'src'
    ) {
      return false;
    }
    return undefined;
  });
}

function cssRange(
  source: postcss.Node['source'],
): WorkshopResourceReferenceTextRange | undefined {
  if (!source?.start || !source.end) return undefined;
  return {
    start: { line: source.start.line, column: source.start.column },
    end: { line: source.end.line, column: source.end.column },
  };
}

export function inspectWorkshopCssResources(
  source: string,
): WorkshopCssResourceInspection {
  const root = postcss.parse(source, { from: undefined });
  const references: WorkshopCssResourceInspection['references'][number][] = [];
  const importRanges: WorkshopResourceReferenceTextRange[] = [];
  root.walkAtRules((rule) => {
    if (rule.name.includes('\\') || rule.params.includes('\\')) {
      throw new TypeError('Workshop CSS resource syntax is unsupported');
    }
    const textRange = cssRange(rule.source);
    if (rule.name.toLowerCase() === 'import') {
      if (textRange) importRanges.push(textRange);
      return;
    }
    inspectCssValue(
      rule.params,
      false,
      ({ value: destination }) => references.push({
        destination,
        ...(textRange === undefined ? {} : { textRange }),
      }),
      () => references.push({
        destination: null,
        ...(textRange === undefined ? {} : { textRange }),
      }),
    );
  });
  root.walkDecls((declaration) => {
    const textRange = cssRange(declaration.source);
    inspectCssValue(
      declaration.value,
      declaration.prop.startsWith('--'),
      ({ value: destination }) => references.push({
        destination,
        ...(textRange === undefined ? {} : { textRange }),
      }),
      () => references.push({
        destination: null,
        ...(textRange === undefined ? {} : { textRange }),
      }),
    );
  });
  return Object.freeze({
    references: Object.freeze(references),
    importRanges: Object.freeze(importRanges),
  });
}

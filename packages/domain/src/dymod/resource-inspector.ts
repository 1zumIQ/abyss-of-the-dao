import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import postcss from 'postcss';
import valueParser, {
  type FunctionNode,
  type Node as CssValueNode,
} from 'postcss-value-parser';
import { visit } from 'unist-util-visit';

import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { mapWorkshopEntryPatchImages } from '@daoyuan/domain/entry-content';
import type { DymodEntryDocumentV1, DymodReplacementDocument } from './manifest-wire';
import type { WorkshopDymodManifestWire } from './contracts';
import { workshopDymodPackageReleaseRootAssetIds } from './release-root-policy';
import { isSafeWorkshopMarkdownExternalLink } from './markdown-link-policy';
import { forEachMarkdownSegment, workshopMarkdownParser } from './markdown-segments';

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
    (segment) => workshopMarkdownParser.parse(segment) as Root,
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

function assertClosedValueNode(node: CssValueNode): void {
  if ('unclosed' in node && node.unclosed) {
    throw new TypeError('Workshop CSS resource syntax is unsupported');
  }
}

/** One resource a stylesheet loads. The value is null when its syntax names no fixed destination. */
type WorkshopCssDestination = Readonly<{
  value: string | null;
  /** Rewrites the destination in place; null where there is nothing to rewrite. */
  replace: ((replacement: string) => void) | null;
}>;

const UNRESOLVED_CSS_DESTINATION: WorkshopCssDestination = Object.freeze({ value: null, replace: null });

function nodeDestination(node: CssValueNode & { value: string }): WorkshopCssDestination {
  assertClosedValueNode(node);
  return { value: node.value, replace: (replacement) => { node.value = replacement; } };
}

/**
 * postcss-value-parser special-cases only lowercase url(), so the same bare
 * destination can be represented either as one word or as contiguous
 * word/div nodes. Treat the latter as one argument without falling back to
 * raw-text matching, then normalize only that argument when rewriting.
 */
function functionArgumentDestination(node: FunctionNode): WorkshopCssDestination {
  const [first] = node.nodes;
  const last = node.nodes.at(-1);
  if (!first || !last) return { value: '', replace: null };
  if (first === last) {
    if (first.type !== 'string' && first.type !== 'word') return UNRESOLVED_CSS_DESTINATION;
    // Lowercase url() is tokenized in legacy URL mode by value-parser, so a
    // nested var()/env()/attr() can surface as a truncated bare word instead
    // of a FunctionNode. Unescaped parentheses are not valid in a bare CSS
    // URL; reject them here instead of treating dynamic input as a path.
    if (first.type === 'word' && /[()]/u.test(first.value)) return UNRESOLVED_CSS_DESTINATION;
    return nodeDestination(first);
  }
  const contiguous = node.nodes.every((child, index, nodes) => (
    (child.type === 'word' || child.type === 'div')
    && (child.type !== 'div' || (child.before === '' && child.after === ''))
    && (index === 0 || nodes[index - 1]?.sourceEndIndex === child.sourceIndex)
  ));
  if (!contiguous) return UNRESOLVED_CSS_DESTINATION;
  return {
    value: valueParser.stringify(node.nodes),
    replace(replacement) {
      node.nodes.splice(0, node.nodes.length, {
        type: 'word',
        value: replacement,
        sourceIndex: first.sourceIndex,
        sourceEndIndex: last.sourceEndIndex,
      });
    },
  };
}

function cssDestinations(node: FunctionNode): readonly WorkshopCssDestination[] {
  const name = node.value.toLowerCase();
  if (name === 'url' || name === 'src') return [functionArgumentDestination(node)];
  if (name === 'image' || name === 'image-set' || name === '-webkit-image-set') {
    return node.nodes.filter((child) => child.type === 'string').map(nodeDestination);
  }
  return [];
}

const DYNAMIC_FUNCTIONS = new Set(['attr', 'env', 'var']);

/** Visits the destinations of one value; returns the value rewritten, or null when nothing was. */
function walkCssValue(
  source: string,
  dynamicAllowed: boolean,
  onDestination: (destination: WorkshopCssDestination) => void,
): string | null {
  const parsed = valueParser(source);
  let changed = false;
  parsed.walk((node) => {
    assertClosedValueNode(node);
    if (node.type !== 'function') return;
    if (node.value.includes('\\')) throw new TypeError('Workshop CSS resource syntax is unsupported');
    for (const { value, replace } of cssDestinations(node)) {
      onDestination({
        value,
        replace: replace && ((replacement) => {
          replace(replacement);
          changed = true;
        }),
      });
    }
    const name = node.value.toLowerCase();
    if (!dynamicAllowed && DYNAMIC_FUNCTIONS.has(name)) {
      onDestination(UNRESOLVED_CSS_DESTINATION);
      return false;
    }
    // url()/src() own their complete argument. Do not emit a duplicate
    // dynamic finding for url(var(...)); the null destination already
    // represents the unresolved resource.
    return name === 'url' || name === 'src' ? false : undefined;
  });
  return changed ? valueParser.stringify(parsed.nodes) : null;
}

/**
 * The grammar of every resource a stylesheet loads, for inspection and for
 * rewriting: at-rule parameters first, then declarations. A substitution
 * function outside a custom property is an unresolved destination. `@import`
 * is reported apart and never rewritten. Throws a TypeError for syntax that
 * could hide a resource. The caller parses, so each keeps its own options.
 */
export function walkWorkshopCssResources(root: postcss.Root, visitor: Readonly<{
  onImport?(rule: postcss.AtRule): void;
  onDestination(destination: WorkshopCssDestination, node: postcss.AtRule | postcss.Declaration): void;
}>): void {
  root.walkAtRules((rule) => {
    if (rule.name.includes('\\') || rule.params.includes('\\')) {
      throw new TypeError('Workshop CSS resource syntax is unsupported');
    }
  });
  root.walkAtRules((rule) => {
    if (rule.name.toLowerCase() === 'import') {
      visitor.onImport?.(rule);
      return;
    }
    const params = walkCssValue(rule.params, false, (destination) => visitor.onDestination(destination, rule));
    if (params !== null) rule.params = params;
  });
  root.walkDecls((declaration) => {
    const value = walkCssValue(
      declaration.value,
      declaration.prop.startsWith('--'),
      (destination) => visitor.onDestination(destination, declaration),
    );
    if (value !== null) declaration.value = value;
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
  const references: WorkshopCssResourceInspection['references'][number][] = [];
  const importRanges: WorkshopResourceReferenceTextRange[] = [];
  // Without `map: false` PostCSS also reads an inline source map and refuses
  // the stylesheet when that is malformed. Compilation does the same, while
  // draft rewrites ignore maps so an author can still rename an asset.
  walkWorkshopCssResources(postcss.parse(source, { from: undefined }), {
    onImport(rule) {
      const textRange = cssRange(rule.source);
      if (textRange) importRanges.push(textRange);
    },
    onDestination({ value: destination }, node) {
      const textRange = cssRange(node.source);
      references.push({
        destination,
        ...(textRange === undefined ? {} : { textRange }),
      });
    },
  });
  return Object.freeze({
    references: Object.freeze(references),
    importRanges: Object.freeze(importRanges),
  });
}

/**
 * Both archive verification and Tavern installation inspect the signed files.
 * Their respective authorities verify the URL-to-asset map before this check.
 */
export function workshopReleaseResourceIssue(
  payload: WorkshopDymodManifestWire['payload'],
  entryDocument: (id: string) => DymodEntryDocumentV1 | DymodReplacementDocument | undefined,
  texts: ReadonlyMap<string, string>,
  byUrl: ReadonlyMap<string, string>,
): string | null {
  const referenced = new Set(workshopDymodPackageReleaseRootAssetIds(payload.assets));
  function use(url: string | null) {
    const id = url === null ? undefined : byUrl.get(url);
    if (id === undefined) return false;
    referenced.add(id);
    return true;
  }
  function markdown(source: string, allowHtml: boolean) {
    const { references, rawHtmlRanges } = inspectWorkshopMarkdownResources(source);
    return (allowHtml || !rawHtmlRanges.length) && references.every(({ kind, destination }) =>
      use(destination) || (kind === 'link' && isSafeWorkshopMarkdownExternalLink(destination)));
  }
  for (const [id, index] of Object.entries(payload.entries)) {
    if (!isWorkshopEntityEntry(index)) continue;
    const entry = entryDocument(id);
    if (isWorkshopReplacementEntry(index)) {
      if (!entry || !('target' in entry)) return `Replacement ${id} is missing its validated document`;
      // Inherited images belong to the target. Only this package's images count.
      if (!entry.patch) continue;
      mapWorkshopEntryPatchImages(entry.patch, image => {
        if (typeof image.url === 'string') use(image.url);
        return image;
      });
      continue;
    }
    if (!entry || !('images' in entry)) return `Worldbook entity ${id} is missing its validated document`;
    if (!entry.images.every(image => use(image.url))) return `Worldbook entity ${id} references an undeclared image URL`;
    if (!markdown(entry.worldbook.content, true)) return 'Worldbook Markdown contains an unresolved or external resource';
  }
  for (const [path, text] of texts) {
    if (path === 'README.md') {
      if (!markdown(text, false)) return 'README contains raw HTML or an unresolved or external resource';
    } else if (path.endsWith('.css')) {
      const { importRanges, references } = inspectWorkshopCssResources(text);
      if (importRanges.length) return 'CSS imports are forbidden';
      if (!references.every(({ destination }) => use(destination))) return 'CSS contains an unresolved or external resource';
    }
  }
  return referenced.size === byUrl.size ? null : 'Every declared asset must be a package release root or used by entry, README, or CSS content';
}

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

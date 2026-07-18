import 'server-only';

import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import type {
  MarkdownResourceInspection,
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
  ResourceReferenceTextRange,
  TransformResourceReferencesInput,
} from './contracts';
import { ResourceReferenceRewriteError } from './contracts';
import { createResourceDestinationRewrite } from './rewrite-destination';

function unwrapDefaultExport<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null && 'default' in value) {
    return (value as { readonly default: Value }).default;
  }
  return value;
}

const markdownProcessor = unified()
  .use(unwrapDefaultExport(remarkParse))
  .use(unwrapDefaultExport(remarkGfm))
  .use(unwrapDefaultExport(remarkStringify), {
    bullet: '-',
    fences: true,
    listItemIndent: 'one',
    resourceLink: true,
  });

function parseMarkdown(source: string): Root {
  try {
    return markdownProcessor.parse(source) as Root;
  } catch (error) {
    throw new ResourceReferenceRewriteError('MARKDOWN_PARSE_FAILED', { cause: error });
  }
}

function serializeMarkdown(tree: Root): string {
  try {
    return markdownProcessor.stringify(tree);
  } catch (error) {
    throw new ResourceReferenceRewriteError('MARKDOWN_SERIALIZE_FAILED', { cause: error });
  }
}

function positionToTextRange(
  position: Nodes['position'],
): ResourceReferenceTextRange | undefined {
  if (!position) return undefined;
  return {
    start: { line: position.start.line, column: position.start.column },
    end: { line: position.end.line, column: position.end.column },
  };
}

/** Uses the exact same GFM parser as mutations, but never serializes or mutates the tree. */
export function inspectMarkdownResourceReferences(
  source: string,
): MarkdownResourceInspection {
  const tree = parseMarkdown(source);
  const getDefinition = definitions(tree);
  const references: MarkdownResourceInspection['references'][number][] = [];
  const rawHtmlRanges: ResourceReferenceTextRange[] = [];

  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      references.push({
        kind: node.type,
        destination: node.url,
        ...(positionToTextRange(node.position) === undefined
          ? {}
          : { textRange: positionToTextRange(node.position) }),
      });
      return;
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') {
      const definition = getDefinition(node.identifier);
      if (!definition) return;
      references.push({
        kind: node.type === 'linkReference' ? 'link' : 'image',
        destination: definition.url,
        ...(positionToTextRange(node.position) === undefined
          ? {}
          : { textRange: positionToTextRange(node.position) }),
      });
      return;
    }
    if (node.type === 'html') {
      const range = positionToTextRange(node.position);
      if (range) rawHtmlRanges.push(range);
    }
  });

  return Object.freeze({
    references: Object.freeze(references),
    rawHtmlRanges: Object.freeze(rawHtmlRanges),
  });
}

export function transformMarkdownResourceReferences(
  input: TransformResourceReferencesInput,
): RewrittenResourceReferences {
  const tree = parseMarkdown(input.source);
  const referencedDefinitionIdentifiers = new Set<string>();
  let changed = false;

  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      const replacement = input.transformDestination(node.url);
      if (replacement !== null) {
        node.url = replacement;
        changed = true;
      }
      return;
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') {
      referencedDefinitionIdentifiers.add(node.identifier);
    }
  });

  const getDefinition = definitions(tree);
  for (const identifier of referencedDefinitionIdentifiers) {
    const definition = getDefinition(identifier);
    if (definition === undefined) {
      continue;
    }
    const replacement = input.transformDestination(definition.url);
    if (replacement !== null) {
      definition.url = replacement;
      changed = true;
    }
  }

  return {
    source: changed ? serializeMarkdown(tree) : input.source,
    changed,
  };
}

export function rewriteMarkdownResourceReferences(
  input: RewriteResourceReferencesInput,
): RewrittenResourceReferences {
  return transformMarkdownResourceReferences({
    source: input.source,
    transformDestination: createResourceDestinationRewrite(input),
  });
}

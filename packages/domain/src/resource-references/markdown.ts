import 'server-only';

import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { forEachMarkdownSegment } from '@daoyuan/domain/dymod/markdown-segments';
import {
  inspectWorkshopMarkdownResources,
  mayHaveWorkshopMarkdownResources,
} from '@daoyuan/domain/dymod/resource-inspector';

import type {
  MarkdownResourceInspection,
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
  TransformMarkdownResourceReferencesInput,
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

export function inspectMarkdownResourceReferences(
  source: string,
): MarkdownResourceInspection {
  return inspectWorkshopMarkdownResources(source);
}

function appendSerialized(
  output: string[],
  tree: Root,
  separator: '' | '\n',
): void {
  const text = serializeMarkdown(tree);
  if (text !== '') output.push(output.length === 0 ? text : separator + text);
}

export function transformMarkdownResourceReferences(
  input: TransformMarkdownResourceReferencesInput,
): RewrittenResourceReferences {
  // No parse or serialization is necessary when no resource syntax can occur.
  // In particular this admits long, unsplittable prose without a whole AST.
  if (!mayHaveWorkshopMarkdownResources(input.source)) {
    return { source: input.source, changed: false };
  }
  const serialized: string[] = [];
  let changed = false;

  forEachMarkdownSegment(input.source, parseMarkdown, ({ tree, offset, separator }) => {
    const changedBefore = changed;
    const definitionKinds = new Map<string, Set<'link' | 'image'>>();
    visit(tree, (node: Nodes) => {
      if (node.type === 'link' || node.type === 'image') {
        const replacement = input.transformDestination(node.url, node.type);
        if (replacement !== null) {
          node.url = replacement;
          changed = true;
        }
        return;
      }
      if (node.type === 'linkReference' || node.type === 'imageReference') {
        const kinds = definitionKinds.get(node.identifier) ?? new Set();
        kinds.add(node.type === 'linkReference' ? 'link' : 'image');
        definitionKinds.set(node.identifier, kinds);
      }
    });

    const getDefinition = definitions(tree);
    for (const [identifier, kinds] of definitionKinds) {
      const definition = getDefinition(identifier);
      if (definition === undefined) {
        continue;
      }
      const destination = definition.url;
      for (const kind of kinds) {
        const replacement = input.transformDestination(destination, kind);
        if (replacement !== null) {
          definition.url = replacement;
          changed = true;
        }
      }
    }

    // An unchanged document is returned verbatim and never serialized. The first
    // change normalizes the whole document, including the segments before it.
    if (!changed) return;
    if (!changedBefore && offset > 0) {
      forEachMarkdownSegment(
        input.source.slice(0, offset),
        parseMarkdown,
        (earlier) => appendSerialized(serialized, earlier.tree, earlier.separator),
      );
    }
    appendSerialized(serialized, tree, separator);
  });

  return {
    source: changed ? serialized.join('') : input.source,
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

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
} from '@daoyuan/domain/dymod/resource-inspector';

import type {
  MarkdownResourceInspection,
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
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

export function inspectMarkdownResourceReferences(
  source: string,
): MarkdownResourceInspection {
  return inspectWorkshopMarkdownResources(source);
}

export function transformMarkdownResourceReferences(
  input: TransformResourceReferencesInput,
): RewrittenResourceReferences {
  const serialized: string[] = [];
  let changed = false;

  forEachMarkdownSegment(input.source, parseMarkdown, ({ tree, separator }) => {
    const referencedDefinitionIdentifiers = new Set<string>();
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

    // The whole document is normalized once any destination in it changes, and
    // a later segment may be the first to change, so every segment serializes.
    const text = serializeMarkdown(tree);
    if (text !== '') serialized.push(serialized.length === 0 ? text : separator + text);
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

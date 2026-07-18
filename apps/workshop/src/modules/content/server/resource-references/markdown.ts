import 'server-only';

import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import type {
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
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

export function rewriteMarkdownResourceReferences(
  input: RewriteResourceReferencesInput,
): RewrittenResourceReferences {
  const rewriteDestination = createResourceDestinationRewrite(input);
  const tree = parseMarkdown(input.source);
  const referencedDefinitionIdentifiers = new Set<string>();
  let changed = false;

  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      const replacement = rewriteDestination(node.url);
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
    const replacement = rewriteDestination(definition.url);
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

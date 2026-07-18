import 'server-only';

import postcss from 'postcss';
import valueParser, { type FunctionNode, type Node } from 'postcss-value-parser';

import type {
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
} from './contracts';
import { ResourceReferenceRewriteError } from './contracts';
import { createResourceDestinationRewrite } from './rewrite-destination';

function parseCss(source: string): postcss.Root {
  try {
    return postcss.parse(source, { from: undefined });
  } catch (error) {
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED', { cause: error });
  }
}

function serializeCss(root: postcss.Root): string {
  try {
    return root.toString();
  } catch (error) {
    throw new ResourceReferenceRewriteError('CSS_SERIALIZE_FAILED', { cause: error });
  }
}

function getUrlDestinationNode(node: FunctionNode): Node | null {
  const meaningfulNodes = node.nodes.filter(
    (child) => child.type !== 'space' && child.type !== 'comment',
  );
  if (meaningfulNodes.length !== 1) {
    return null;
  }
  const [destination] = meaningfulNodes;
  return destination?.type === 'string' || destination?.type === 'word'
    ? destination
    : null;
}

export function rewriteCssResourceReferences(
  input: RewriteResourceReferencesInput,
): RewrittenResourceReferences {
  const rewriteDestination = createResourceDestinationRewrite(input);
  const root = parseCss(input.source);
  let changed = false;

  root.walkDecls((declaration) => {
    const parsedValue = valueParser(declaration.value);
    let declarationChanged = false;
    parsedValue.walk((node) => {
      if (node.type !== 'function' || node.value.toLowerCase() !== 'url') {
        return;
      }
      const destination = getUrlDestinationNode(node);
      if (destination === null) {
        return;
      }
      const replacement = rewriteDestination(destination.value);
      if (replacement !== null) {
        destination.value = replacement;
        declarationChanged = true;
        changed = true;
      }
    });
    if (declarationChanged) {
      declaration.value = valueParser.stringify(parsedValue.nodes);
    }
  });

  return {
    source: changed ? serializeCss(root) : input.source,
    changed,
  };
}

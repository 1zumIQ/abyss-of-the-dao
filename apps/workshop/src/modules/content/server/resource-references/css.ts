import 'server-only';

import postcss from 'postcss';
import valueParser, { type FunctionNode, type Node } from 'postcss-value-parser';

import type {
  CssResourceInspection,
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
  ResourceReferenceTextRange,
} from './contracts';
import { ResourceReferenceRewriteError } from './contracts';
import { createResourceDestinationRewrite } from './rewrite-destination';

function parseCss(source: string): postcss.Root {
  try {
    const root = postcss.parse(source, { from: undefined });
    root.walkAtRules((rule) => {
      if (rule.name.includes('\\') || rule.params.includes('\\')) {
        throw new Error('Escaped CSS at-rule identifiers are not supported');
      }
    });
    return root;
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

function assertPlainFunctionIdentifier(node: FunctionNode): void {
  if (node.value.includes('\\') || node.unclosed) {
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
  }
}

function assertClosedValueNode(node: Node): void {
  if ('unclosed' in node && node.unclosed) {
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
  }
}

type CssDestination = Readonly<{
  value: string | null;
  replace: ((replacement: string) => void) | null;
}>;

function mutableNodeDestination(node: Node & { value: string }): CssDestination {
  if ('unclosed' in node && node.unclosed) {
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
  }
  return {
    value: node.value,
    replace(replacement) {
      node.value = replacement;
    },
  };
}

/**
 * postcss-value-parser special-cases only lowercase url(), so the same bare
 * destination can be represented either as one word or as contiguous
 * word/div nodes. Treat the latter as one AST argument without falling back
 * to raw-text matching, then normalize only that argument when rewriting.
 */
function functionArgumentDestination(node: FunctionNode): CssDestination {
  if (node.nodes.length === 0) return { value: '', replace: null };
  if (node.nodes.length === 1) {
    const [destination] = node.nodes;
    if (destination?.type === 'string' || destination?.type === 'word') {
      // Lowercase url() is tokenized in legacy URL mode by value-parser, so a
      // nested var()/env()/attr() can surface as a truncated bare word instead
      // of a FunctionNode. Unescaped parentheses are not valid in a bare CSS
      // URL; reject them here instead of treating dynamic input as a path.
      if (destination.type === 'word' && /[()]/u.test(destination.value)) {
        return { value: null, replace: null };
      }
      return mutableNodeDestination(destination);
    }
    return { value: null, replace: null };
  }

  const isContiguousBareValue = node.nodes.every((child, index, nodes) => (
    (child.type === 'word' || child.type === 'div')
    && (child.type !== 'div' || (child.before === '' && child.after === ''))
    && (index === 0 || nodes[index - 1]?.sourceEndIndex === child.sourceIndex)
  ));
  if (!isContiguousBareValue) return { value: null, replace: null };

  const [first] = node.nodes;
  const last = node.nodes.at(-1);
  if (!first || !last) return { value: null, replace: null };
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

function cssResourceDestinations(node: FunctionNode): readonly CssDestination[] {
  const functionName = node.value.toLowerCase();
  if (functionName === 'url' || functionName === 'src') {
    return [functionArgumentDestination(node)];
  }
  if (
    functionName === 'image'
    || functionName === 'image-set'
    || functionName === '-webkit-image-set'
  ) {
    return node.nodes
      .filter((child) => child.type === 'string')
      .map(mutableNodeDestination);
  }
  return [];
}

const DYNAMIC_SUBSTITUTION_FUNCTIONS = new Set(['attr', 'env', 'var']);

function isDynamicSubstitution(node: FunctionNode): boolean {
  return DYNAMIC_SUBSTITUTION_FUNCTIONS.has(node.value.toLowerCase());
}

function sourceToTextRange(
  source: postcss.Node['source'],
): ResourceReferenceTextRange | undefined {
  if (!source?.start || !source.end) return undefined;
  return {
    start: { line: source.start.line, column: source.start.column },
    end: { line: source.end.line, column: source.end.column },
  };
}

/** Uses the mutation parser and walks declaration values without changing author CSS. */
export function inspectCssResourceReferences(source: string): CssResourceInspection {
  const root = parseCss(source);
  const references: CssResourceInspection['references'][number][] = [];
  const importRanges: ResourceReferenceTextRange[] = [];

  try {
    root.walkAtRules((rule) => {
      if (rule.name.toLowerCase() !== 'import') return;
      const range = sourceToTextRange(rule.source);
      if (range) importRanges.push(range);
    });
    root.walkDecls((declaration) => {
      const parsedValue = valueParser(declaration.value);
      const dynamicSubstitutionAllowed = declaration.prop.startsWith('--');
      parsedValue.walk((node) => {
        assertClosedValueNode(node);
        if (node.type !== 'function') return;
        assertPlainFunctionIdentifier(node);
        const range = sourceToTextRange(declaration.source);
        const destinations = cssResourceDestinations(node);
        destinations.forEach(({ value: destination }) => {
          references.push({
            destination,
            ...(range === undefined ? {} : { textRange: range }),
          });
        });
        if (
          !dynamicSubstitutionAllowed
          && isDynamicSubstitution(node)
        ) {
          references.push({
            destination: null,
            ...(range === undefined ? {} : { textRange: range }),
          });
          return false;
        }
        // url()/src() own their complete argument. Do not emit a duplicate
        // dynamic finding for url(var(...)); the null destination already
        // represents the unresolved resource.
        if (
          node.value.toLowerCase() === 'url'
          || node.value.toLowerCase() === 'src'
        ) {
          return false;
        }
        return undefined;
      });
    });
  } catch (error) {
    if (error instanceof ResourceReferenceRewriteError) throw error;
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED', { cause: error });
  }

  return Object.freeze({
    references: Object.freeze(references),
    importRanges: Object.freeze(importRanges),
  });
}

export function rewriteCssResourceReferences(
  input: RewriteResourceReferencesInput,
): RewrittenResourceReferences {
  const rewriteDestination = createResourceDestinationRewrite(input);
  const root = parseCss(input.source);
  let changed = false;

  try {
    root.walkDecls((declaration) => {
      const parsedValue = valueParser(declaration.value);
      const dynamicSubstitutionAllowed = declaration.prop.startsWith('--');
      let declarationChanged = false;
      parsedValue.walk((node) => {
        assertClosedValueNode(node);
        if (node.type !== 'function') return;
        assertPlainFunctionIdentifier(node);
        const destinations = cssResourceDestinations(node);
        destinations.forEach((destination) => {
          if (destination.value === null) {
            throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
          }
          if (destination.replace === null) return;
          const replacement = rewriteDestination(destination.value);
          if (replacement !== null) {
            destination.replace(replacement);
            declarationChanged = true;
            changed = true;
          }
        });
        if (!dynamicSubstitutionAllowed && isDynamicSubstitution(node)) {
          throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
        }
        if (
          node.value.toLowerCase() === 'url'
          || node.value.toLowerCase() === 'src'
        ) {
          return false;
        }
        return undefined;
      });
      if (declarationChanged) {
        declaration.value = valueParser.stringify(parsedValue.nodes);
      }
    });
  } catch (error) {
    if (error instanceof ResourceReferenceRewriteError) throw error;
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED', { cause: error });
  }

  return {
    source: changed ? serializeCss(root) : input.source,
    changed,
  };
}

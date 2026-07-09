import type { CompiledScanRules } from './scan-rules';
import type { TermMatch, TermMatcher } from './term-matcher';

export type ScanResult = {
  replacementCount: number;
};

export type ScanOptions = {
  scanRules: CompiledScanRules;
  maxMatchesPerRoot?: number;
  maxTextNodesPerRoot?: number;
  maxTextCharactersPerRoot?: number;
};

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;
const SHOW_TEXT = 4;
const DEFAULT_MAX_MATCHES_PER_ROOT = 100;
const DEFAULT_MAX_TEXT_NODES_PER_ROOT = 500;
const DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT = 100000;
export function scanElementForTerms(
  root: Element,
  matcher: TermMatcher,
  options: ScanOptions,
): ScanResult {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === 'true') {
    return { replacementCount: 0 };
  }

  const { scanRules } = options;
  const maxMatchesPerRoot = normalizeNonNegativeLimit(options.maxMatchesPerRoot, DEFAULT_MAX_MATCHES_PER_ROOT);
  const maxTextNodesPerRoot = normalizeNonNegativeLimit(
    options.maxTextNodesPerRoot,
    DEFAULT_MAX_TEXT_NODES_PER_ROOT,
  );
  const maxTextCharactersPerRoot = normalizeNonNegativeLimit(
    options.maxTextCharactersPerRoot,
    DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT,
  );
  if (
    maxMatchesPerRoot <= 0
    || maxTextNodesPerRoot <= 0
    || maxTextCharactersPerRoot <= 0
    || isSkippedElement(root, scanRules)
  ) {
    return { replacementCount: 0 };
  }

  let replacementCount = 0;
  let textNodeCount = 0;
  let textCharacterCount = 0;
  const textNodes = createTextNodeWalker(root, scanRules);

  let textNode = textNodes.nextNode() as Text | null;
  while (textNode && textNodeCount < maxTextNodesPerRoot && textCharacterCount < maxTextCharactersPerRoot) {
    const remainingMatches = maxMatchesPerRoot - replacementCount;
    if (remainingMatches <= 0) {
      break;
    }

    textNodeCount += 1;
    const text = textNode.nodeValue ?? '';
    const remainingCharacters = maxTextCharactersPerRoot - textCharacterCount;
    const searchableText = text.length > remainingCharacters ? text.slice(0, remainingCharacters) : text;
    textCharacterCount += searchableText.length;

    const matches = matcher.findMatches(searchableText, { maxMatches: remainingMatches });
    if (matches.length === 0) {
      textNode = textNodes.nextNode() as Text | null;
      continue;
    }

    const nextTextNode = textNodes.nextNode() as Text | null;
    replaceTextNode(textNode, matches);
    replacementCount += matches.length;
    textNode = nextTextNode;
  }

  if (replacementCount > 0) {
    root.setAttribute(PROCESSED_ATTRIBUTE, 'true');
  }

  return { replacementCount };
}

function createTextNodeWalker(root: Element, scanRules: CompiledScanRules): TreeWalker {
  const ownerDocument = root.ownerDocument;
  return ownerDocument.createTreeWalker(root, SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim() || !node.parentElement) {
        return FILTER_REJECT;
      }

      return isSkippedTextContainer(node.parentElement, root, scanRules) ? FILTER_REJECT : FILTER_ACCEPT;
    },
  });
}

function isSkippedElement(element: Element, scanRules: CompiledScanRules): boolean {
  return scanRules.shouldSkipSelf(element) || scanRules.shouldSkipClosestAncestor(element);
}

function isSkippedTextContainer(element: Element, root: Element, scanRules: CompiledScanRules): boolean {
  return scanRules.shouldSkipSelf(element) || scanRules.shouldSkipClosestAncestor(element, root);
}

function replaceTextNode(textNode: Text, matches: readonly TermMatch[]): void {
  const ownerDocument = textNode.ownerDocument;
  const text = textNode.nodeValue ?? '';
  const fragment = ownerDocument.createDocumentFragment();
  let cursor = 0;

  for (const match of matches) {
    if (match.start < cursor) {
      continue;
    }
    if (match.start > cursor) {
      fragment.append(ownerDocument.createTextNode(text.slice(cursor, match.start)));
    }

    const termElement = ownerDocument.createElement('dao-term');
    termElement.setAttribute('data-term-id', match.recordId);
    if (match.records.length > 1) {
      termElement.setAttribute('data-term-candidate-ids', match.records.map((record) => record.id).join('\n'));
    }
    termElement.textContent = text.slice(match.start, match.end);
    fragment.append(termElement);
    cursor = match.end;
  }

  if (cursor < text.length) {
    fragment.append(ownerDocument.createTextNode(text.slice(cursor)));
  }

  textNode.parentNode?.replaceChild(fragment, textNode);
}

function normalizeNonNegativeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(value));
}

import type { TermMatch, TermMatcher } from './term-matcher';

export type ScanResult = {
  replacementCount: number;
};

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;
const SHOW_TEXT = 4;
const SKIPPED_TAGS = new Set([
  'a',
  'button',
  'code',
  'input',
  'kbd',
  'noscript',
  'option',
  'pre',
  'samp',
  'script',
  'select',
  'style',
  'textarea',
]);

export function scanElementForTerms(
  root: Element,
  matcher: TermMatcher,
  options?: { maxMatchesPerRoot?: number },
): ScanResult {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === 'true') {
    return { replacementCount: 0 };
  }

  const maxMatchesPerRoot = options?.maxMatchesPerRoot ?? 100;
  if (maxMatchesPerRoot <= 0 || isInSkippedRegion(root)) {
    return { replacementCount: 0 };
  }

  const textNodes = collectTextNodes(root);
  let replacementCount = 0;

  for (const textNode of textNodes) {
    const remainingMatches = maxMatchesPerRoot - replacementCount;
    if (remainingMatches <= 0) {
      break;
    }

    const matches = matcher.findMatches(textNode.nodeValue ?? '', { maxMatches: remainingMatches });
    if (matches.length === 0) {
      continue;
    }

    replaceTextNode(textNode, matches);
    replacementCount += matches.length;
  }

  if (replacementCount > 0) {
    root.setAttribute(PROCESSED_ATTRIBUTE, 'true');
  }

  return { replacementCount };
}

function collectTextNodes(root: Element): Text[] {
  const textNodes: Text[] = [];
  const ownerDocument = root.ownerDocument;
  const walker = ownerDocument.createTreeWalker(root, SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim() || !node.parentElement) {
        return FILTER_REJECT;
      }

      return hasSkippedAncestor(node.parentElement, root) || isInEditableRegion(node.parentElement, root)
        ? FILTER_REJECT
        : FILTER_ACCEPT;
    },
  });

  let currentNode = walker.nextNode();
  while (currentNode) {
    textNodes.push(currentNode as Text);
    currentNode = walker.nextNode();
  }

  return textNodes;
}

function hasSkippedAncestor(element: Element, root: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (shouldSkipElement(current)) {
      return true;
    }
    if (current === root) {
      return false;
    }
    current = current.parentElement;
  }

  return false;
}

function shouldSkipElement(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  return tagName.startsWith('dao-')
    || SKIPPED_TAGS.has(tagName)
    || element.hasAttribute('data-daoyuan-term-ignore')
    || element.getAttribute('aria-hidden') === 'true';
}

function isInSkippedRegion(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (shouldSkipElement(current)) {
      return true;
    }
    current = current.parentElement;
  }

  return isInEditableRegion(element);
}

function isInEditableRegion(element: Element, boundary?: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (current.hasAttribute('contenteditable')) {
      return current.getAttribute('contenteditable')?.trim().toLowerCase() !== 'false';
    }
    if (boundary && current === boundary) {
      return false;
    }
    current = current.parentElement;
  }

  return false;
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
    termElement.textContent = text.slice(match.start, match.end);
    fragment.append(termElement);
    cursor = match.end;
  }

  if (cursor < text.length) {
    fragment.append(ownerDocument.createTextNode(text.slice(cursor)));
  }

  textNode.parentNode?.replaceChild(fragment, textNode);
}

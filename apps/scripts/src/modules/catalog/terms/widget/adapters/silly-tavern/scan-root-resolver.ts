import type { TavernBridge } from './scan-eligibility';
import { isEligibleScanRoot, messageIdForElement } from './scan-eligibility';
import type {
  CompiledRootMatch,
  CompiledScanRules,
  ScanBoundary,
} from '../../highlighting/scan-rules';

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const WIDGET_ID_ATTRIBUTE = 'data-dao-widget-id';

export function collectScanRoots(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  tavernBridge?: TavernBridge,
): Element[] {
  return scanRules.queryRoots(root)
    .filter(({ element, rule }) => isEligibleScanRoot(element, rule.eligibility, tavernBridge))
    .map(({ element }) => element);
}

export function findScanRootForElement(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  element: Element,
  tavernBridge?: TavernBridge,
): Element | undefined {
  const match = scanRules.findClosestRoot(element, root);
  if (!match) {
    return undefined;
  }

  return isEligibleMatch(match, tavernBridge) ? match.element : undefined;
}

export function collectAffectedScanRootsForMutations(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  mutationRecords: MutationRecord[],
  tavernBridge?: TavernBridge,
): Set<Element> {
  const roots = new Set<Element>();

  for (const mutationRecord of mutationRecords) {
    if (isWidgetOwnedMutationRecord(mutationRecord)) {
      continue;
    }

    addAffectedScanRoot(roots, root, scanRules, mutationRecord.target, tavernBridge);
    mutationRecord.addedNodes.forEach((node) => {
      addAffectedScanRoot(roots, root, scanRules, node, tavernBridge);
      addDescendantScanRoots(roots, root, scanRules, node, tavernBridge);
    });
  }

  // Processed markers are migration-shim only; the streaming pipeline keys state by messageId.
  roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
  return roots;
}

export function findTavernMessageBodyById(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  messageId: number,
  tavernBridge?: TavernBridge,
): Element | undefined {
  const fromBridge = normalizeDisplayedMessage(tavernBridge?.retrieveDisplayedMessage?.(messageId));
  if (fromBridge && rootContainsElement(root, fromBridge)) {
    const resolvedBridgeRoot = resolveMessageScanRoot(root, scanRules, fromBridge, tavernBridge);
    if (resolvedBridgeRoot) {
      return resolvedBridgeRoot;
    }
  }

  return findTavernMessageBodyByDomId(root, scanRules, messageId, tavernBridge);
}

function addAffectedScanRoot(
  roots: Set<Element>,
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  node: Node,
  tavernBridge?: TavernBridge,
): void {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || !rootContainsElement(root, element)) {
    return;
  }

  const scanRoot = findScanRootForElement(root, scanRules, element, tavernBridge);
  if (scanRoot) {
    roots.add(scanRoot);
  }
}

function addDescendantScanRoots(
  roots: Set<Element>,
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  node: Node,
  tavernBridge?: TavernBridge,
): void {
  if (!(node instanceof Element)) {
    return;
  }

  for (const match of scanRules.queryRoots(node)) {
    if (rootContainsElement(root, match.element) && isEligibleMatch(match, tavernBridge)) {
      roots.add(match.element);
    }
  }
}

function isWidgetOwnedMutationRecord(mutationRecord: MutationRecord): boolean {
  if (mutationRecord.type !== 'childList') {
    return false;
  }

  const changedNodes = [
    ...Array.from(mutationRecord.addedNodes),
    ...Array.from(mutationRecord.removedNodes),
  ];
  return changedNodes.length > 0 && changedNodes.every(isWidgetOwnedNode);
}

function isWidgetOwnedNode(node: Node): boolean {
  if (!(node instanceof Element)) {
    return false;
  }

  const tagName = node.tagName.toLowerCase();
  return tagName === 'dao-term-popover'
    || tagName === 'dao-modal-frame'
    || node.hasAttribute(WIDGET_ID_ATTRIBUTE);
}

function resolveMessageScanRoot(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  element: Element,
  tavernBridge?: TavernBridge,
): Element | undefined {
  const closestRoot = findScanRootForElement(root, scanRules, element, tavernBridge);
  if (closestRoot) {
    return closestRoot;
  }

  for (const match of scanRules.queryRoots(element)) {
    if (rootContainsElement(root, match.element) && isEligibleMatch(match, tavernBridge)) {
      return match.element;
    }
  }

  return undefined;
}

function findTavernMessageBodyByDomId(
  root: ScanBoundary,
  scanRules: CompiledScanRules,
  messageId: number,
  tavernBridge?: TavernBridge,
): Element | undefined {
  const candidates = root instanceof Element && root.matches('.mes')
    ? [root]
    : Array.from(root.querySelectorAll('.mes'));
  const messageElement = candidates.find((element) => messageIdForElement(element) === messageId);

  return messageElement
    ? resolveMessageScanRoot(root, scanRules, messageElement, tavernBridge)
    : undefined;
}

function isEligibleMatch(match: CompiledRootMatch, tavernBridge?: TavernBridge): boolean {
  return isEligibleScanRoot(match.element, match.rule.eligibility, tavernBridge);
}

function rootContainsElement(root: ScanBoundary, element: Element): boolean {
  if (root instanceof Document) {
    return root.documentElement.contains(element);
  }
  if (root instanceof Element) {
    return root === element || root.contains(element);
  }
  return root.contains(element);
}

function normalizeDisplayedMessage(value: unknown): Element | undefined {
  if (value instanceof Element) {
    return value;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const maybeGet = (value as { get?: unknown }).get;
  if (typeof maybeGet === 'function') {
    const getElement = maybeGet as (index: number) => unknown;
    const element = Reflect.apply(getElement, value, [0]);
    return element instanceof Element ? element : undefined;
  }

  const first = (value as { 0?: unknown })[0];
  return first instanceof Element ? first : undefined;
}

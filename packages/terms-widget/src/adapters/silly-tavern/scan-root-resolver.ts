import type { TavernHelperHost } from '@daoyuan/tavern-runtime/host-operations';
import { isEligibleScanRoot, messageIdForElement } from './scan-eligibility';
import {
  scanBoundaryContains,
  type CompiledRootMatch,
  type CompiledScanRules,
  type ScanBoundary,
} from '../../highlighting/scan-rules';
import { WIDGET_ID_ATTRIBUTE } from '../../highlighting/dom-attributes';

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';

/** The widget boundary, rules and Tavern Helper every scan in one install shares. */
export type ScanScope = Readonly<{
  root: ScanBoundary;
  scanRules: CompiledScanRules;
  tavernHelper?: TavernHelperHost;
}>;

/** Resolves eligible scan roots inside one widget's boundary. */
type ScanRootResolver = Readonly<{
  all(): Element[];
  closestTo(element: Element): Element | undefined;
  affectedBy(mutationRecords: MutationRecord[]): Set<Element>;
  messageBody(messageId: number): Element | undefined;
}>;

export function createScanRootResolver({
  root,
  scanRules,
  tavernHelper,
}: ScanScope): ScanRootResolver {
  const isEligible = (match: CompiledRootMatch): boolean => (
    isEligibleScanRoot(match.element, match.rule.eligibility, tavernHelper)
  );

  const closestTo = (element: Element): Element | undefined => {
    const match = scanRules.findClosestRoot(element, root);
    return match && isEligible(match) ? match.element : undefined;
  };

  const isEligibleInScope = (match: CompiledRootMatch): boolean => (
    scanBoundaryContains(root, match.element) && isEligible(match)
  );

  const resolveMessageRoot = (element: Element): Element | undefined => (
    closestTo(element) ?? scanRules.queryRoots(element).find(isEligibleInScope)?.element
  );

  const addAffectedRoot = (roots: Set<Element>, node: Node): void => {
    const element = node instanceof Element ? node : node.parentElement;
    if (!element || !scanBoundaryContains(root, element)) {
      return;
    }

    const scanRoot = closestTo(element);
    if (scanRoot) {
      roots.add(scanRoot);
    }
  };

  const messageBodyByDomId = (messageId: number): Element | undefined => {
    const candidates = root instanceof Element && root.matches('.mes')
      ? [root]
      : Array.from(root.querySelectorAll('.mes'));
    const messageElement = candidates.find((element) => messageIdForElement(element) === messageId);

    return messageElement ? resolveMessageRoot(messageElement) : undefined;
  };

  return Object.freeze({
    all() {
      return scanRules.queryRoots(root)
        .filter(isEligible)
        .map(({ element }) => element);
    },
    closestTo,
    affectedBy(mutationRecords) {
      const roots = new Set<Element>();

      for (const mutationRecord of mutationRecords) {
        if (isWidgetOwnedMutationRecord(mutationRecord)) {
          continue;
        }

        addAffectedRoot(roots, mutationRecord.target);
        mutationRecord.addedNodes.forEach((node) => {
          addAffectedRoot(roots, node);
          if (node instanceof Element) {
            for (const match of scanRules.queryRoots(node)) {
              if (isEligibleInScope(match)) {
                roots.add(match.element);
              }
            }
          }
        });
      }

      // Processed markers are migration-shim only; the streaming pipeline keys state by messageId.
      roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
      return roots;
    },
    messageBody(messageId) {
      const fromBridge = normalizeDisplayedMessage(tavernHelper?.readDisplayedMessage(messageId));
      if (fromBridge && scanBoundaryContains(root, fromBridge)) {
        const resolvedBridgeRoot = resolveMessageRoot(fromBridge);
        if (resolvedBridgeRoot) {
          return resolvedBridgeRoot;
        }
      }

      return messageBodyByDomId(messageId);
    },
  });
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

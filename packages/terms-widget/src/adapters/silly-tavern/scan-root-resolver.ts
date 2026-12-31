import type { TavernHelperHost } from '@daoyuan/tavern-runtime/host-operations';
import { DAO_TERM_POPOVER_TAG_NAME } from '@daoyuan/term-popover/element';
import { findTavernMessageElement, getMetadataMessageEligibility, isEligibleScanRoot, messageIdForElement } from './scan-eligibility';
import {
  scanBoundaryContains,
  type CompiledRootMatch,
  type CompiledScanRules,
  type ScanBoundary,
} from '../../highlighting/scan-rules';
import type { ReportTermWidgetFailure } from '../../installation/widget-failures';
import { MODAL_FRAME_TAG, WIDGET_ID_ATTRIBUTE } from '../../highlighting/dom-attributes';

const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';

/** The widget boundary, rules and Tavern Helper every scan in one install shares. */
export type ScanScope = Readonly<{
  root: ScanBoundary;
  scanRules: CompiledScanRules;
  tavernHelper?: TavernHelperHost;
  reportFailure?: ReportTermWidgetFailure;
}>;

/** Resolves eligible scan roots inside one widget's boundary. */
export type ScanRootResolver = Readonly<{
  all(): Element[];
  invalidate(): void;
  invalidateMessage(messageId: number): Element[];
  closestTo(element: Element): Element | undefined;
  affectedBy(mutationRecords: MutationRecord[]): Set<Element>;
  messageBody(messageId: number): Element | undefined;
}>;

export function createScanRootResolver({
  root,
  scanRules,
  tavernHelper,
  reportFailure,
}: ScanScope): ScanRootResolver {
  // Rows may be reused for another ID. Keep only metadata, so a DOM fallback
  // always reflects the row's current visibility attributes.
  let facts = new WeakMap<Element, { id: number; eligible?: boolean }>();
  const isEligible = (match: CompiledRootMatch, batch?: Map<number, boolean | undefined>): boolean =>
    isEligibleScanRoot(match.element, match.rule.eligibility, (row) => {
      const id = messageIdForElement(row);
      if (id === undefined) return undefined;
      const previous = facts.get(row);
      if (previous?.id === id) return previous.eligible;
      const eligible = batch?.has(id) ? batch.get(id) : getMetadataMessageEligibility(row, tavernHelper, reportFailure);
      batch?.set(id, eligible);
      facts.set(row, { id, eligible });
      return eligible;
    });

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

  const addAffectedRoot = (roots: Map<Element, CompiledRootMatch>, node: Node): void => {
    const element = node instanceof Element ? node : node.parentElement;
    if (!element || !scanBoundaryContains(root, element)) {
      return;
    }

    const match = scanRules.findClosestRoot(element, root);
    if (match) roots.set(match.element, match);
  };

  const mountedRows = (): Element[] => root instanceof Element && root.matches('.mes')
    ? [root]
    : Array.from(root.querySelectorAll('.mes'));

  const messageBodyByDomId = (messageId: number): Element | undefined => {
    const row = mountedRows().find((element) => messageIdForElement(element) === messageId);
    return row ? resolveMessageRoot(row) : undefined;
  };

  return Object.freeze({
    invalidate() {
      facts = new WeakMap();
    },
    invalidateMessage(messageId) {
      const rows = mountedRows().filter((row) => messageIdForElement(row) === messageId);
      for (const row of rows) facts.delete(row);
      return rows;
    },
    all() {
      const batch = new Map<number, boolean | undefined>();
      return scanRules.queryRoots(root)
        .filter((match) => isEligible(match, batch))
        .map(({ element }) => element);
    },
    closestTo,
    affectedBy(mutationRecords) {
      const candidates = new Map<Element, CompiledRootMatch>();

      for (const mutationRecord of mutationRecords) {
        if (isWidgetOwnedMutationRecord(mutationRecord)) {
          continue;
        }

        addAffectedRoot(candidates, mutationRecord.target);
        mutationRecord.addedNodes.forEach((node) => {
          addAffectedRoot(candidates, node);
          if (node instanceof Element) {
            for (const match of scanRules.queryRoots(node)) {
              if (scanBoundaryContains(root, match.element)) {
                candidates.set(match.element, match);
              }
            }
          }
        });
      }

      for (const element of candidates.keys()) {
        const row = findTavernMessageElement(element);
        if (row) facts.delete(row);
      }
      const roots = new Set<Element>();
      const batch = new Map<number, boolean | undefined>();
      for (const match of candidates.values()) {
        if (isEligible(match, batch)) roots.add(match.element);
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
  return tagName === DAO_TERM_POPOVER_TAG_NAME
    || tagName === MODAL_FRAME_TAG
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

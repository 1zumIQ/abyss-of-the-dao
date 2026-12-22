import { readTavernStreamingMessageId } from '@daoyuan/tavern-runtime/host-operations';
import {
  findTavernMessageElement,
  messageIdForElement, readHostMessageId } from './scan-eligibility';
import type { ScanRootResolver } from './scan-root-resolver';

export type MessageBindingResolver = {
  activeStreamingMessageId(): number | undefined;
  rootForMessageId(messageId: number): Element | undefined;
  latestEligibleRoot(): Element | undefined;
  messageIdForRoot(root: Element): number | undefined;
};

/**
 * Message id discovery and root resolution only.
 * latestEligibleRoot is a compatibility fallback — never durable state.
 */
export function createMessageBindingResolver(
  scanRoots: ScanRootResolver,
): MessageBindingResolver {
  return {
    activeStreamingMessageId: defaultStreamingProcessorMessageId,
    rootForMessageId(messageId) {
      return scanRoots.messageBody(messageId);
    },
    latestEligibleRoot() {
      return scanRoots.all().at(-1);
    },
    messageIdForRoot(scanRoot) {
      const messageElement = findTavernMessageElement(scanRoot) ?? scanRoot;
      return messageIdForElement(messageElement);
    },
  };
}

function defaultStreamingProcessorMessageId(): number | undefined {
  try {
    return readHostMessageId(readTavernStreamingMessageId(globalThis as typeof globalThis & Window));
  } catch {
    return undefined;
  }
}

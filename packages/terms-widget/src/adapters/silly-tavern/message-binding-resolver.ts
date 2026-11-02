import { findSillyTavernContext } from '@daoyuan/tavern-runtime/host-operations';
import {
  findTavernMessageElement,
  messageIdForElement,
} from './scan-eligibility';
import { createScanRootResolver, type ScanScope } from './scan-root-resolver';

export type MessageBindingResolver = {
  activeStreamingMessageId(): number | undefined;
  rootForMessageId(messageId: number): Element | undefined;
  latestEligibleRoot(): Element | undefined;
  messageIdForRoot(root: Element): number | undefined;
};

type MessageBindingResolverOptions = ScanScope & {
  /**
   * Optional host context probe; the SillyTavern context's `streamingProcessor.messageId` by default.
   */
  getStreamingProcessorMessageId?: () => number | undefined;
};

/**
 * Message id discovery and root resolution only.
 * latestEligibleRoot is a compatibility fallback — never durable state.
 */
export function createMessageBindingResolver(
  options: MessageBindingResolverOptions,
): MessageBindingResolver {
  const getStreamingProcessorMessageId = options.getStreamingProcessorMessageId
    ?? defaultStreamingProcessorMessageId;
  const scanRoots = createScanRootResolver(options);

  return {
    activeStreamingMessageId() {
      const fromProcessor = getStreamingProcessorMessageId();
      if (fromProcessor !== undefined) {
        return fromProcessor;
      }
      return undefined;
    },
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
    const processor: unknown = findSillyTavernContext(globalThis as typeof globalThis & Window)?.streamingProcessor;
    const messageId = typeof processor === 'object' && processor !== null
      ? (processor as { messageId?: unknown }).messageId
      : undefined;
    if (typeof messageId === 'number' && Number.isFinite(messageId)) {
      return messageId;
    }
    if (typeof messageId === 'string') {
      const parsed = Number.parseInt(messageId, 10);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

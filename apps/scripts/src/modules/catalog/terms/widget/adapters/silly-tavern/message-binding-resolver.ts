import {
  findTavernMessageElement,
  messageIdForElement,
  type TavernBridge,
} from './scan-eligibility';
import {
  collectScanRoots,
  findTavernMessageBodyById,
} from './scan-root-resolver';
import type { CompiledScanRules } from '../../highlighting/scan-rules';

export type MessageBindingResolver = {
  activeStreamingMessageId(): number | undefined;
  rootForMessageId(messageId: number): Element | undefined;
  latestEligibleRoot(): Element | undefined;
  messageIdForRoot(root: Element): number | undefined;
};

export type MessageBindingResolverOptions = {
  root: Document | DocumentFragment | Element;
  scanRules: CompiledScanRules;
  tavernBridge?: TavernBridge;
  /**
   * Optional host context probe. Prefer SillyTavern.getContext().streamingProcessor?.messageId.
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

  return {
    activeStreamingMessageId() {
      const fromProcessor = getStreamingProcessorMessageId();
      if (fromProcessor !== undefined) {
        return fromProcessor;
      }
      return undefined;
    },
    rootForMessageId(messageId) {
      return findTavernMessageBodyById(
        options.root,
        options.scanRules,
        messageId,
        options.tavernBridge,
      );
    },
    latestEligibleRoot() {
      const roots = collectScanRoots(options.root, options.scanRules, options.tavernBridge);
      return roots.at(-1);
    },
    messageIdForRoot(scanRoot) {
      const messageElement = findTavernMessageElement(scanRoot) ?? scanRoot;
      return messageIdForElement(messageElement);
    },
  };
}

function defaultStreamingProcessorMessageId(): number | undefined {
  const sillyTavern = (globalThis as {
    SillyTavern?: {
      getContext?: () => {
        streamingProcessor?: { messageId?: unknown };
      };
    };
  }).SillyTavern;

  try {
    const messageId = sillyTavern?.getContext?.()?.streamingProcessor?.messageId;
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

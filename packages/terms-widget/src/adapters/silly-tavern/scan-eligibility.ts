import type { TavernChatMessagesQuery, TavernHelperHost } from '@daoyuan/tavern-runtime/host-operations';
import type { ScanRootEligibility } from '../../highlighting/scan-rules';
import type { ReportTermWidgetFailure } from '../../installation/widget-failures';

export function isEligibleScanRoot(
  element: Element,
  eligibility: ScanRootEligibility,
  readMetadata: (row: Element) => boolean | undefined = () => undefined,
): boolean {
  if (eligibility === 'any') {
    return true;
  }

  const messageElement = findTavernMessageElement(element);
  if (!messageElement) {
    return false;
  }

  const metadataEligibility = readMetadata(messageElement);
  if (metadataEligibility !== undefined) {
    return metadataEligibility;
  }

  return isDomEligibleTavernMessage(messageElement);
}

/** A message ID as Tavern passes it: a finite number, or a string read in base 10. */
export function readHostMessageId(value: unknown): number | undefined {
  const messageId = typeof value === 'string' ? Number.parseInt(value, 10) : value;
  return typeof messageId === 'number' && Number.isFinite(messageId) ? messageId : undefined;
}

export function findTavernMessageElement(element: Element): Element | undefined {
  return element.closest('.mes') ?? undefined;
}

/**
 * What Tavern says about the message, or `undefined` when it has no answer and
 * the DOM decides. A Helper that lacks a read has no answer; one that throws
 * is reported too.
 */
export function getMetadataMessageEligibility(
  messageElement: Element,
  tavernHelper: TavernHelperHost | undefined,
  reportFailure?: ReportTermWidgetFailure,
): boolean | undefined {
  const messageId = messageIdForElement(messageElement);
  if (messageId === undefined || tavernHelper === undefined) {
    return undefined;
  }

  try {
    const summary = tavernHelper.readChatMessageSummary?.(messageId);
    if (summary) return summary.role === 'assistant' && !summary.isHidden;

    const readMessages = (query?: TavernChatMessagesQuery) => (
      readTavernMessages(tavernHelper, messageId, query, reportFailure)
    );
    const strictMessages = readMessages({ role: 'assistant', hide_state: 'unhidden' });
    const strictEligibility = getBridgeMessagesEligibility(strictMessages, messageId);
    if (strictEligibility !== undefined) {
      return strictEligibility;
    }

    const broadMessages = readMessages({ role: 'all' });
    const broadEligibility = getBridgeMessagesEligibility(broadMessages, messageId);
    if (broadEligibility !== undefined) {
      return broadEligibility;
    }

    const unfilteredMessages = readMessages();
    const unfilteredEligibility = getBridgeMessagesEligibility(unfilteredMessages, messageId);
    if (unfilteredEligibility !== undefined) {
      return unfilteredEligibility;
    }

    return Array.isArray(strictMessages) || Array.isArray(broadMessages) || Array.isArray(unfilteredMessages)
      ? false
      : undefined;
  } catch (error) {
    reportFailure?.('tavern-message-unreadable', error);
    return undefined;
  }
}

export function isDomEligibleTavernMessage(messageElement: Element): boolean {
  return !hasTruthyAttribute(messageElement, 'is_user')
    && !hasTruthyAttribute(messageElement, 'data-is-user')
    && !hasTruthyAttribute(messageElement, 'is_system')
    && !hasTruthyAttribute(messageElement, 'data-is-system')
    && !messageElement.hasAttribute('hidden')
    && messageElement.getAttribute('aria-hidden') !== 'true'
    && !messageElement.classList.contains('displayNone');
}

export function messageIdForElement(element: Element): number | undefined {
  const rawValue = element.getAttribute('mesid')
    ?? element.getAttribute('data-message-id')
    ?? element.getAttribute('data-mesid');
  if (!rawValue) {
    return undefined;
  }

  const messageId = Number.parseInt(rawValue, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}

function readTavernMessages(
  tavernHelper: TavernHelperHost,
  messageId: number,
  query: TavernChatMessagesQuery | undefined,
  reportFailure: ReportTermWidgetFailure | undefined,
): unknown[] | undefined {
  try {
    const messages = tavernHelper.readChatMessages(messageId, query);
    return Array.isArray(messages) ? messages : undefined;
  } catch (error) {
    reportFailure?.('tavern-message-unreadable', error);
    return undefined;
  }
}

function getBridgeMessagesEligibility(messages: unknown[] | undefined, messageId: number): boolean | undefined {
  if (!messages || messages.length === 0) {
    return undefined;
  }

  return messages.some((message) => (
    isRecord(message)
    // Helper clamps out-of-range and relative IDs to a different chat row.
    && (message.message_id === undefined || message.message_id === messageId)
    && message.role === 'assistant'
    && message.is_hidden !== true
  ));
}

function hasTruthyAttribute(element: Element, attribute: string): boolean {
  const value = element.getAttribute(attribute);
  return value === '' || value?.toLowerCase() === 'true' || value === '1';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

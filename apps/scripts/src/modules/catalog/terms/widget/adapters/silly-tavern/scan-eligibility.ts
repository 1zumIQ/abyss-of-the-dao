import type { ScanRootEligibility } from '../../highlighting/scan-rules';

export type TavernBridge = {
  tavern_events?: Record<string, unknown>;
  eventOn?: (eventName: string, listener: (...args: unknown[]) => void) => { stop?: () => void } | void;
  eventMakeFirst?: (eventName: string, listener: (...args: unknown[]) => void) => { stop?: () => void } | void;
  retrieveDisplayedMessage?: (messageId: number) => unknown;
  getChatMessages?: (
    messageId: number,
    options?: { role?: 'assistant' | 'all' | string; hide_state?: 'unhidden' | string },
  ) => unknown;
};

export function isEligibleScanRoot(
  element: Element,
  eligibility: ScanRootEligibility,
  tavernBridge?: TavernBridge,
): boolean {
  if (eligibility === 'any') {
    return true;
  }

  const messageElement = findTavernMessageElement(element);
  if (!messageElement) {
    return false;
  }

  const metadataEligibility = getMetadataMessageEligibility(messageElement, tavernBridge);
  if (metadataEligibility !== undefined) {
    return metadataEligibility;
  }

  return isDomEligibleTavernMessage(messageElement);
}

export function findTavernMessageElement(element: Element): Element | undefined {
  return element.closest('.mes') ?? undefined;
}

export function getMetadataMessageEligibility(
  messageElement: Element,
  tavernBridge: TavernBridge | undefined,
): boolean | undefined {
  const messageId = messageIdForElement(messageElement);
  if (messageId === undefined || typeof tavernBridge?.getChatMessages !== 'function') {
    return undefined;
  }

  try {
    const strictMessages = getTavernBridgeMessages(tavernBridge, messageId, {
      role: 'assistant',
      hide_state: 'unhidden',
    });
    const strictEligibility = getBridgeMessagesEligibility(strictMessages);
    if (strictEligibility !== undefined) {
      return strictEligibility;
    }

    const broadMessages = getTavernBridgeMessages(tavernBridge, messageId, { role: 'all' });
    const broadEligibility = getBridgeMessagesEligibility(broadMessages);
    if (broadEligibility !== undefined) {
      return broadEligibility;
    }

    const unfilteredMessages = getTavernBridgeMessages(tavernBridge, messageId);
    const unfilteredEligibility = getBridgeMessagesEligibility(unfilteredMessages);
    if (unfilteredEligibility !== undefined) {
      return unfilteredEligibility;
    }

    return Array.isArray(strictMessages) || Array.isArray(broadMessages) || Array.isArray(unfilteredMessages)
      ? false
      : undefined;
  } catch {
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

function getTavernBridgeMessages(
  tavernBridge: TavernBridge,
  messageId: number,
  options?: { role?: 'assistant' | 'all' | string; hide_state?: 'unhidden' | string },
): unknown[] | undefined {
  try {
    const messages = tavernBridge.getChatMessages?.(messageId, options);
    return Array.isArray(messages) ? messages : undefined;
  } catch {
    return undefined;
  }
}

function getBridgeMessagesEligibility(messages: unknown[] | undefined): boolean | undefined {
  if (!messages || messages.length === 0) {
    return undefined;
  }

  return messages.some((message) => (
    isRecord(message)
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

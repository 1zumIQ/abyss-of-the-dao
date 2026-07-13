import type { ApplauseFeedbackPresentation } from '../applause/feedback-presentation';
import { APPLAUSE_BADGE_TIERS } from '../applause/ranking';

export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE = 'daoyuan-applause-embed';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION = 1;

export type ApplauseEmbedDisplayState = 'confirmed' | 'optimistic' | 'loading' | 'failed';
export type ApplauseEmbedHoldState = 'idle' | 'arming' | 'active' | 'complete';
export type ApplauseEmbedMessageType =
  | 'ready'
  | 'state'
  | 'action'
  | 'feedback'
  | 'overlay'
  | 'error';

export type ApplauseEmbedState = {
  busy: boolean;
  count?: number;
  countText: string;
  disabled: boolean;
  displayState: ApplauseEmbedDisplayState;
  holdState: ApplauseEmbedHoldState;
};

type ApplauseEmbedMessageBase<TType extends ApplauseEmbedMessageType> = {
  source: typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE;
  type: TType;
  version: typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION;
  instanceId: string;
};

export type ApplauseEmbedReadyMessage = ApplauseEmbedMessageBase<'ready'>;

export type ApplauseEmbedStateMessage = ApplauseEmbedMessageBase<'state'> & {
  payload: ApplauseEmbedState;
};

export type ApplauseEmbedActionMessage = ApplauseEmbedMessageBase<'action'> & {
  payload: {
    continuous: boolean;
    count: number;
  };
};

export type ApplauseEmbedFeedbackMessage = ApplauseEmbedMessageBase<'feedback'> & {
  payload: {
    presentation: ApplauseFeedbackPresentation | null;
  };
};

export type ApplauseEmbedOverlayMessage = ApplauseEmbedMessageBase<'overlay'> & {
  payload: {
    open: boolean;
  };
};

export type ApplauseEmbedErrorMessage = ApplauseEmbedMessageBase<'error'> & {
  payload: {
    message: string;
  };
};

export type ApplauseEmbedMessage =
  | ApplauseEmbedReadyMessage
  | ApplauseEmbedStateMessage
  | ApplauseEmbedActionMessage
  | ApplauseEmbedFeedbackMessage
  | ApplauseEmbedOverlayMessage
  | ApplauseEmbedErrorMessage;

export function createApplauseEmbedReadyMessage(instanceId: string): ApplauseEmbedReadyMessage {
  return createMessage('ready', instanceId);
}

export function createApplauseEmbedStateMessage(
  instanceId: string,
  state: ApplauseEmbedState,
): ApplauseEmbedStateMessage {
  return {
    ...createMessage('state', instanceId),
    payload: state,
  };
}

export function createApplauseEmbedActionMessage(
  instanceId: string,
  count: number,
  continuous: boolean,
): ApplauseEmbedActionMessage {
  return {
    ...createMessage('action', instanceId),
    payload: { count, continuous },
  };
}

export function createApplauseEmbedFeedbackMessage(
  instanceId: string,
  presentation: ApplauseFeedbackPresentation | null,
): ApplauseEmbedFeedbackMessage {
  return {
    ...createMessage('feedback', instanceId),
    payload: { presentation },
  };
}

export function createApplauseEmbedOverlayMessage(
  instanceId: string,
  open: boolean,
): ApplauseEmbedOverlayMessage {
  return {
    ...createMessage('overlay', instanceId),
    payload: { open },
  };
}

export function createApplauseEmbedErrorMessage(
  instanceId: string,
  message: string,
): ApplauseEmbedErrorMessage {
  return {
    ...createMessage('error', instanceId),
    payload: { message },
  };
}

export function isApplauseEmbedMessage(value: unknown): value is ApplauseEmbedMessage {
  if (!isRecord(value)) return false;
  if (
    value.source !== DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE
    || value.version !== DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION
    || typeof value.type !== 'string'
    || typeof value.instanceId !== 'string'
    || value.instanceId.length === 0
  ) return false;

  if (value.type === 'ready') {
    return hasOnlyKeys(value, ['source', 'type', 'version', 'instanceId']);
  }
  if (!hasOnlyKeys(value, ['source', 'type', 'version', 'instanceId', 'payload'])) {
    return false;
  }

  switch (value.type) {
    case 'state':
      return isStatePayload(value.payload);
    case 'action':
      return isActionPayload(value.payload);
    case 'feedback':
      return isFeedbackPayload(value.payload);
    case 'overlay':
      return isOpenPayload(value.payload);
    case 'error':
      return isErrorPayload(value.payload);
    default:
      return false;
  }
}

function createMessage<TType extends ApplauseEmbedMessageType>(
  type: TType,
  instanceId: string,
): ApplauseEmbedMessageBase<TType> {
  return {
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type,
    version: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
    instanceId,
  };
}

function isStatePayload(value: unknown): value is ApplauseEmbedState {
  if (!isRecord(value)) return false;
  const allowedKeys = ['busy', 'count', 'countText', 'disabled', 'displayState', 'holdState'];
  if (!hasOnlyOptionalKeys(value, allowedKeys) || !hasRequiredKeys(value, [
    'busy',
    'countText',
    'disabled',
    'displayState',
    'holdState',
  ])) return false;

  return typeof value.busy === 'boolean'
    && (value.count === undefined || (
      typeof value.count === 'number'
      && Number.isSafeInteger(value.count)
      && value.count >= 0
    ))
    && typeof value.countText === 'string'
    && typeof value.disabled === 'boolean'
    && ['confirmed', 'optimistic', 'loading', 'failed'].includes(String(value.displayState))
    && ['idle', 'arming', 'active', 'complete'].includes(String(value.holdState));
}

function isActionPayload(value: unknown): value is ApplauseEmbedActionMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['count', 'continuous'])
    && typeof value.count === 'number'
    && Number.isSafeInteger(value.count)
    && value.count > 0
    && typeof value.continuous === 'boolean';
}

function isOpenPayload(
  value: unknown,
): value is ApplauseEmbedOverlayMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['open'])
    && typeof value.open === 'boolean';
}

function isFeedbackPayload(value: unknown): value is ApplauseEmbedFeedbackMessage['payload'] {
  if (!isRecord(value) || !hasOnlyKeys(value, ['presentation'])) return false;
  const presentation = value.presentation;
  if (presentation === null) return true;
  if (!isRecord(presentation) || !hasOnlyKeys(presentation, [
    'badge',
    'continuous',
    'currentText',
    'direction',
    'open',
    'quota',
    'revision',
  ])) return false;
  return isFeedbackBadge(presentation.badge)
    && typeof presentation.continuous === 'boolean'
    && typeof presentation.currentText === 'string'
    && ['up', 'down', 'none'].includes(String(presentation.direction))
    && typeof presentation.open === 'boolean'
    && isFeedbackQuota(presentation.quota)
    && typeof presentation.revision === 'number'
    && Number.isSafeInteger(presentation.revision)
    && presentation.revision >= 0;
}

function isFeedbackBadge(value: unknown): value is ApplauseFeedbackPresentation['badge'] {
  if (!isRecord(value) || typeof value.state !== 'string') return false;
  if (value.state === 'ranked') {
    return hasOnlyKeys(value, ['state', 'tier', 'rank'])
      && APPLAUSE_BADGE_TIERS.includes(value.tier as typeof APPLAUSE_BADGE_TIERS[number])
      && typeof value.rank === 'number'
      && Number.isSafeInteger(value.rank)
      && value.rank > 0;
  }
  return ['unranked', 'loading', 'failed'].includes(value.state)
    && hasOnlyKeys(value, ['state']);
}

function isFeedbackQuota(value: unknown): value is ApplauseFeedbackPresentation['quota'] {
  if (!isRecord(value) || !hasOnlyKeys(value, ['limit', 'remaining', 'state'])) return false;
  return typeof value.limit === 'number'
    && Number.isSafeInteger(value.limit)
    && value.limit > 0
    && typeof value.remaining === 'number'
    && Number.isSafeInteger(value.remaining)
    && value.remaining >= 0
    && value.remaining <= value.limit
    && ['unknown', 'provisional', 'authoritative', 'stale', 'exhausted'].includes(String(value.state));
}

function isErrorPayload(value: unknown): value is ApplauseEmbedErrorMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['message'])
    && typeof value.message === 'string'
    && value.message.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowedKeys.length && keys.every((key) => allowedKeys.includes(key));
}

function hasOnlyOptionalKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function hasRequiredKeys(value: Record<string, unknown>, requiredKeys: readonly string[]): boolean {
  return requiredKeys.every((key) => Object.hasOwn(value, key));
}

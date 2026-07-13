export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE = 'daoyuan-applause-embed';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION = 1;

export type ApplauseEmbedDisplayState = 'confirmed' | 'optimistic' | 'loading' | 'failed';
export type ApplauseEmbedHoldState = 'idle' | 'arming' | 'active' | 'complete';
export type ApplauseEmbedMessageType = 'ready' | 'state' | 'action' | 'overlay' | 'error';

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
    case 'overlay':
      return isOverlayPayload(value.payload);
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

function isOverlayPayload(value: unknown): value is ApplauseEmbedOverlayMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['open'])
    && typeof value.open === 'boolean';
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

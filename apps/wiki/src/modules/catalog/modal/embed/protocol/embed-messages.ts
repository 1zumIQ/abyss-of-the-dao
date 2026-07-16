export const DAOYUAN_EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
export const DAOYUAN_EMBED_MESSAGE_VERSION = 1;

export type DaoyuanEmbedMessageType =
  | 'ready'
  | 'close'
  | 'route-change'
  | 'share'
  | 'error'
  | 'close-request'
  | 'focus-request';

type MessageBase<TType extends DaoyuanEmbedMessageType> = {
  source: typeof DAOYUAN_EMBED_MESSAGE_SOURCE;
  type: TType;
  version: typeof DAOYUAN_EMBED_MESSAGE_VERSION;
};

export type EmbedRouteChangePayload = {
  path: string;
};

export type EmbedSharePayload = {
  path: string;
};

export type EmbedErrorPayload = {
  message: string;
  path?: string;
};

export type EmbedReadyMessage = MessageBase<'ready'>;
export type EmbedCloseMessage = MessageBase<'close'>;
export type EmbedRouteChangeMessage = MessageBase<'route-change'> & {
  payload: EmbedRouteChangePayload;
};
export type EmbedShareMessage = MessageBase<'share'> & {
  payload?: EmbedSharePayload;
};
export type EmbedErrorMessage = MessageBase<'error'> & {
  payload: EmbedErrorPayload;
};
export type EmbedCloseRequestMessage = MessageBase<'close-request'>;
export type EmbedFocusRequestMessage = MessageBase<'focus-request'>;

export type IframeToParentEmbedMessage =
  | EmbedReadyMessage
  | EmbedCloseMessage
  | EmbedRouteChangeMessage
  | EmbedShareMessage
  | EmbedErrorMessage;

export type ParentToIframeEmbedMessage =
  | EmbedCloseRequestMessage
  | EmbedFocusRequestMessage;

export type DaoyuanEmbedMessage =
  | IframeToParentEmbedMessage
  | ParentToIframeEmbedMessage;

export function createEmbedReadyMessage(): EmbedReadyMessage {
  return createMessage('ready');
}

export function createEmbedCloseMessage(): EmbedCloseMessage {
  return createMessage('close');
}

export function createEmbedRouteChangeMessage(path: string): EmbedRouteChangeMessage {
  return {
    ...createMessage('route-change'),
    payload: { path },
  };
}

export function createEmbedShareMessage(path?: string): EmbedShareMessage {
  return path ? { ...createMessage('share'), payload: { path } } : createMessage('share');
}

export function createEmbedErrorMessage(message: string, path?: string): EmbedErrorMessage {
  return {
    ...createMessage('error'),
    payload: path ? { message, path } : { message },
  };
}

export function createEmbedCloseRequestMessage(): EmbedCloseRequestMessage {
  return createMessage('close-request');
}

export function createEmbedFocusRequestMessage(): EmbedFocusRequestMessage {
  return createMessage('focus-request');
}

export function isDaoyuanEmbedMessage(value: unknown): value is DaoyuanEmbedMessage {
  if (!isRecord(value)) {
    return false;
  }

  if (
    value.source !== DAOYUAN_EMBED_MESSAGE_SOURCE
    || value.version !== DAOYUAN_EMBED_MESSAGE_VERSION
    || typeof value.type !== 'string'
  ) {
    return false;
  }

  switch (value.type) {
    case 'ready':
    case 'close':
    case 'close-request':
    case 'focus-request':
      return hasOnlyKeys(value, ['source', 'type', 'version']);
    case 'route-change':
      return hasOnlyKeys(value, ['source', 'type', 'version', 'payload'])
        && isRouteChangePayload(value.payload);
    case 'share':
      return hasOnlyKeys(value, ['source', 'type', 'version'])
        || (
          hasOnlyKeys(value, ['source', 'type', 'version', 'payload'])
          && isSharePayload(value.payload)
        );
    case 'error':
      return hasOnlyKeys(value, ['source', 'type', 'version', 'payload'])
        && isErrorPayload(value.payload);
    default:
      return false;
  }
}

export function isIframeToParentEmbedMessage(value: unknown): value is IframeToParentEmbedMessage {
  return isDaoyuanEmbedMessage(value)
    && (
      value.type === 'ready'
      || value.type === 'close'
      || value.type === 'route-change'
      || value.type === 'share'
      || value.type === 'error'
    );
}

export function isParentToIframeEmbedMessage(value: unknown): value is ParentToIframeEmbedMessage {
  return isDaoyuanEmbedMessage(value)
    && (value.type === 'close-request' || value.type === 'focus-request');
}

function createMessage<TType extends DaoyuanEmbedMessageType>(type: TType): MessageBase<TType> {
  return {
    source: DAOYUAN_EMBED_MESSAGE_SOURCE,
    type,
    version: DAOYUAN_EMBED_MESSAGE_VERSION,
  };
}

function isRouteChangePayload(value: unknown): value is EmbedRouteChangePayload {
  return isRecord(value)
    && hasOnlyKeys(value, ['path'])
    && typeof value.path === 'string';
}

function isSharePayload(value: unknown): value is EmbedSharePayload {
  return isRecord(value)
    && hasOnlyKeys(value, ['path'])
    && typeof value.path === 'string';
}

function isErrorPayload(value: unknown): value is EmbedErrorPayload {
  return isRecord(value)
    && (hasOnlyKeys(value, ['message']) || hasOnlyKeys(value, ['message', 'path']))
    && typeof value.message === 'string'
    && (value.path === undefined || typeof value.path === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowedKeys.length
    && keys.every((key) => allowedKeys.includes(key));
}

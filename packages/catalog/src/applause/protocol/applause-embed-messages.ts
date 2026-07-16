export const DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE = 'daoyuan-applause-host';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE = 'daoyuan-applause-embed';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION = 2;

export type ApplauseEmbedHoldState = 'idle' | 'arming' | 'active' | 'complete';
export type ApplauseEmbedSurface = 'closed' | 'feedback' | 'auth';

export type ApplauseEmbedTarget = {
  characterId: number;
  label: string;
  version: string;
};

export type ApplauseVersionPolicy = (version: string) => boolean;

export type ApplauseEmbedAnchor = {
  height: number;
  left: number;
  top: number;
  width: number;
};

export type ApplauseEmbedGestureIntent =
  | {
      kind: 'pointer-start';
      clientX: number;
      clientY: number;
      elapsedMs: number;
      pointerId: number;
      pointerType: string;
    }
  | {
      kind: 'pointer-move';
      clientX: number;
      clientY: number;
      pointerId: number;
    }
  | { kind: 'pointer-end'; pointerId: number }
  | { kind: 'pointer-cancel'; pointerId: number }
  | { kind: 'key-start'; key: 'Enter' | ' '; elapsedMs: number }
  | { kind: 'key-end'; key: 'Enter' | ' ' };

export type ApplauseEmbedState = {
  busy: boolean;
  disabled: boolean;
  holdState: ApplauseEmbedHoldState;
};

type MessageEnvelope<TSource extends string, TType extends string> = {
  channelId: string;
  source: TSource;
  type: TType;
  version: typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION;
};

type OwnerEnvelope<TSource extends string, TType extends string> = MessageEnvelope<TSource, TType> & {
  ownerId: string;
  revision: number;
};

export type ApplauseHostGestureMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
  'gesture'
> & {
  payload: {
    anchor: ApplauseEmbedAnchor;
    intent: ApplauseEmbedGestureIntent;
    target?: ApplauseEmbedTarget;
  };
};

export type ApplauseHostAnchorMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
  'anchor'
> & {
  payload: ApplauseEmbedAnchor;
};

export type ApplauseHostDismissMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
  'dismiss'
>;

export type ApplauseHostReleaseMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
  'release'
>;

export type ApplauseHostMessage =
  | ApplauseHostGestureMessage
  | ApplauseHostAnchorMessage
  | ApplauseHostDismissMessage
  | ApplauseHostReleaseMessage;

export type ApplauseEmbedReadyMessage = MessageEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'ready'
>;

export type ApplauseEmbedStateMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'state'
> & {
  payload: ApplauseEmbedState;
};

export type ApplauseEmbedActionMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'action'
> & {
  payload: {
    continuous: boolean;
    count: number;
  };
};

export type ApplauseEmbedSurfaceMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'surface'
> & {
  payload: {
    surface: ApplauseEmbedSurface;
  };
};

export type ApplauseEmbedErrorMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'error'
> & {
  payload: {
    code: string;
    message: string;
  };
};

export type ApplauseEmbedMessage =
  | ApplauseEmbedReadyMessage
  | ApplauseEmbedStateMessage
  | ApplauseEmbedActionMessage
  | ApplauseEmbedSurfaceMessage
  | ApplauseEmbedErrorMessage;

export function createApplauseHostGestureMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  anchor: ApplauseEmbedAnchor,
  intent: ApplauseEmbedGestureIntent,
  target?: ApplauseEmbedTarget,
): ApplauseHostGestureMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
      'gesture',
      channelId,
      ownerId,
      revision,
    ),
    payload: {
      anchor,
      intent,
      ...(target ? { target } : {}),
    },
  };
}

export function createApplauseHostAnchorMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  anchor: ApplauseEmbedAnchor,
): ApplauseHostAnchorMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
      'anchor',
      channelId,
      ownerId,
      revision,
    ),
    payload: anchor,
  };
}

export function createApplauseHostDismissMessage(
  channelId: string,
  ownerId: string,
  revision: number,
): ApplauseHostDismissMessage {
  return createOwnerEnvelope(
    DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    'dismiss',
    channelId,
    ownerId,
    revision,
  );
}

export function createApplauseHostReleaseMessage(
  channelId: string,
  ownerId: string,
  revision: number,
): ApplauseHostReleaseMessage {
  return createOwnerEnvelope(
    DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    'release',
    channelId,
    ownerId,
    revision,
  );
}

export function createApplauseEmbedReadyMessage(
  channelId: string,
): ApplauseEmbedReadyMessage {
  return createEnvelope(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE, 'ready', channelId);
}

export function createApplauseEmbedStateMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  state: ApplauseEmbedState,
): ApplauseEmbedStateMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      'state',
      channelId,
      ownerId,
      revision,
    ),
    payload: state,
  };
}

export function createApplauseEmbedActionMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  count: number,
  continuous: boolean,
): ApplauseEmbedActionMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      'action',
      channelId,
      ownerId,
      revision,
    ),
    payload: { count, continuous },
  };
}

export function createApplauseEmbedSurfaceMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  surface: ApplauseEmbedSurface,
): ApplauseEmbedSurfaceMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      'surface',
      channelId,
      ownerId,
      revision,
    ),
    payload: { surface },
  };
}

export function createApplauseEmbedErrorMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  message: string,
  code = 'action-error',
): ApplauseEmbedErrorMessage {
  return {
    ...createOwnerEnvelope(
      DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      'error',
      channelId,
      ownerId,
      revision,
    ),
    payload: { code, message },
  };
}

export function isApplauseHostMessage(
  value: unknown,
  isAllowedVersion: ApplauseVersionPolicy,
): value is ApplauseHostMessage {
  if (!isOwnerEnvelope(value, DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE)) return false;
  if (value.type === 'dismiss' || value.type === 'release') {
    return hasOnlyKeys(value, OWNER_ENVELOPE_KEYS);
  }
  if (value.type === 'anchor') {
    return hasOnlyKeys(value, [...OWNER_ENVELOPE_KEYS, 'payload'])
      && isAnchor(value.payload);
  }
  if (value.type !== 'gesture') return false;
  if (!hasOnlyKeys(value, [...OWNER_ENVELOPE_KEYS, 'payload'])) return false;
  return isGesturePayload(value.payload, isAllowedVersion);
}

export function isApplauseEmbedMessage(value: unknown): value is ApplauseEmbedMessage {
  if (!isRecord(value)) return false;
  if (
    value.source !== DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE
    || value.version !== DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION
    || !isChannelId(value.channelId)
    || typeof value.type !== 'string'
  ) return false;

  if (value.type === 'ready') return hasOnlyKeys(value, ENVELOPE_KEYS);
  if (!isOwnerEnvelope(value, DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE)) return false;
  if (!hasOnlyKeys(value, [...OWNER_ENVELOPE_KEYS, 'payload'])) return false;

  switch (value.type) {
    case 'state':
      return isStatePayload(value.payload);
    case 'action':
      return isActionPayload(value.payload);
    case 'surface':
      return isSurfacePayload(value.payload);
    case 'error':
      return isErrorPayload(value.payload);
    default:
      return false;
  }
}

const ENVELOPE_KEYS = ['channelId', 'source', 'type', 'version'];
const OWNER_ENVELOPE_KEYS = [...ENVELOPE_KEYS, 'ownerId', 'revision'];

function createEnvelope<TSource extends string, TType extends string>(
  source: TSource,
  type: TType,
  channelId: string,
): MessageEnvelope<TSource, TType> {
  return {
    channelId,
    source,
    type,
    version: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  };
}

function createOwnerEnvelope<TSource extends string, TType extends string>(
  source: TSource,
  type: TType,
  channelId: string,
  ownerId: string,
  revision: number,
): OwnerEnvelope<TSource, TType> {
  return {
    ...createEnvelope(source, type, channelId),
    ownerId,
    revision,
  };
}

function isOwnerEnvelope(value: unknown, source: string): value is Record<string, unknown> & {
  channelId: string;
  ownerId: string;
  revision: number;
  source: string;
  type: string;
  version: number;
} {
  return isRecord(value)
    && value.source === source
    && value.version === DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION
    && isChannelId(value.channelId)
    && isOwnerId(value.ownerId)
    && isRevision(value.revision)
    && typeof value.type === 'string';
}

function isGesturePayload(
  value: unknown,
  isAllowedVersion: ApplauseVersionPolicy,
): value is ApplauseHostGestureMessage['payload'] {
  if (!isRecord(value) || !hasOnlyKeys(value, ['anchor', 'intent', 'target'])) return false;
  if (!isAnchor(value.anchor) || !isGestureIntent(value.intent)) return false;
  const requiresTarget = value.intent.kind === 'pointer-start' || value.intent.kind === 'key-start';
  if (requiresTarget) return isTarget(value.target, isAllowedVersion);
  return value.target === undefined;
}

function isGestureIntent(value: unknown): value is ApplauseEmbedGestureIntent {
  if (!isRecord(value) || typeof value.kind !== 'string') return false;
  switch (value.kind) {
    case 'pointer-start':
      return hasOnlyKeys(value, [
        'kind',
        'clientX',
        'clientY',
        'elapsedMs',
        'pointerId',
        'pointerType',
      ])
        && isFiniteNumber(value.clientX)
        && isFiniteNumber(value.clientY)
        && isNonNegativeFiniteNumber(value.elapsedMs)
        && isPointerId(value.pointerId)
        && typeof value.pointerType === 'string'
        && value.pointerType.length <= 32;
    case 'pointer-move':
      return hasOnlyKeys(value, ['kind', 'clientX', 'clientY', 'pointerId'])
        && isFiniteNumber(value.clientX)
        && isFiniteNumber(value.clientY)
        && isPointerId(value.pointerId);
    case 'pointer-end':
    case 'pointer-cancel':
      return hasOnlyKeys(value, ['kind', 'pointerId']) && isPointerId(value.pointerId);
    case 'key-start':
      return hasOnlyKeys(value, ['kind', 'key', 'elapsedMs'])
        && isActivationKey(value.key)
        && isNonNegativeFiniteNumber(value.elapsedMs);
    case 'key-end':
      return hasOnlyKeys(value, ['kind', 'key']) && isActivationKey(value.key);
    default:
      return false;
  }
}

function isTarget(
  value: unknown,
  isAllowedVersion: ApplauseVersionPolicy,
): value is ApplauseEmbedTarget {
  if (!isRecord(value) || !hasOnlyKeys(value, ['characterId', 'label', 'version'])) return false;
  return Number.isSafeInteger(value.characterId)
    && Number(value.characterId) > 0
    && typeof value.label === 'string'
    && value.label.length > 0
    && value.label.length <= 256
    && typeof value.version === 'string'
    && isAllowedVersion(value.version);
}

function isAnchor(value: unknown): value is ApplauseEmbedAnchor {
  return isRecord(value)
    && hasOnlyKeys(value, ['height', 'left', 'top', 'width'])
    && isNonNegativeFiniteNumber(value.height)
    && isFiniteNumber(value.left)
    && isFiniteNumber(value.top)
    && isNonNegativeFiniteNumber(value.width);
}

function isStatePayload(value: unknown): value is ApplauseEmbedState {
  return isRecord(value)
    && hasOnlyKeys(value, ['busy', 'disabled', 'holdState'])
    && typeof value.busy === 'boolean'
    && typeof value.disabled === 'boolean'
    && ['idle', 'arming', 'active', 'complete'].includes(String(value.holdState));
}

function isActionPayload(value: unknown): value is ApplauseEmbedActionMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['continuous', 'count'])
    && Number.isSafeInteger(value.count)
    && Number(value.count) > 0
    && typeof value.continuous === 'boolean';
}

function isSurfacePayload(value: unknown): value is ApplauseEmbedSurfaceMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['surface'])
    && ['closed', 'feedback', 'auth'].includes(String(value.surface));
}

function isErrorPayload(value: unknown): value is ApplauseEmbedErrorMessage['payload'] {
  return isRecord(value)
    && hasOnlyKeys(value, ['code', 'message'])
    && typeof value.code === 'string'
    && value.code.length > 0
    && value.code.length <= 128
    && typeof value.message === 'string'
    && value.message.length > 0
    && value.message.length <= 1024;
}

function isActivationKey(value: unknown): value is 'Enter' | ' ' {
  return value === 'Enter' || value === ' ';
}

function isChannelId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{16,128}$/i.test(value);
}

function isOwnerId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{8,128}$/i.test(value);
}

function isRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isPointerId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key))
    && allowed.every((key) => key in value || key === 'target');
}

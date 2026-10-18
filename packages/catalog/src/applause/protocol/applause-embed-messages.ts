import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE = 'daoyuan-applause-host';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE = 'daoyuan-applause-embed';
export const DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION = 2 as const;
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION = 3 as const;

export type ApplauseVersionPolicy = (version: string) => boolean;

export type ApplauseEmbedHoldState = 'idle' | 'arming' | 'active' | 'complete';
export type ApplauseEmbedSurface = 'closed' | 'feedback' | 'auth';
export type ApplauseEmbedTarget = {
  characterId: number;
  label: string;
  version: string;
};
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
};
type OwnerEnvelope<TSource extends string, TType extends string> = MessageEnvelope<
  TSource,
  TType
> & {
  ownerId: string;
  revision: number;
};
type SchemaMessageEnvelope<Message> = {
  schemaVersion: typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION;
  data: Message;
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
> & { payload: ApplauseEmbedAnchor };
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
> & { payload: ApplauseEmbedState };
export type ApplauseEmbedActionMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'action'
> & { payload: { continuous: boolean; count: number } };
export type ApplauseEmbedSurfaceMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'surface'
> & { payload: { surface: ApplauseEmbedSurface } };
export type ApplauseEmbedErrorMessage = OwnerEnvelope<
  typeof DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  'error'
> & { payload: { code: string; message: string } };
export type ApplauseEmbedMessage =
  | ApplauseEmbedReadyMessage
  | ApplauseEmbedStateMessage
  | ApplauseEmbedActionMessage
  | ApplauseEmbedSurfaceMessage
  | ApplauseEmbedErrorMessage;
export type ApplauseHostMessageEnvelope = SchemaMessageEnvelope<ApplauseHostMessage>;
export type ApplauseEmbedMessageEnvelope = SchemaMessageEnvelope<ApplauseEmbedMessage>;

const channelIdSchema = z.string().regex(/^[a-z0-9_-]{16,128}$/iu);
const ownerIdSchema = z.string().regex(/^[a-z0-9_-]{8,128}$/iu);
const revisionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const pointerIdSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const finiteNumberSchema = z.number().finite();
const nonNegativeFiniteNumberSchema = finiteNumberSchema.min(0);
const activationKeySchema = z.union([z.literal('Enter'), z.literal(' ')]);

const applauseEmbedTargetSchema = z.object({
  characterId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  label: z.string().min(1).max(256),
  version: z.string().min(1),
});

const applauseEmbedAnchorSchema = z.object({
  height: nonNegativeFiniteNumberSchema,
  left: finiteNumberSchema,
  top: finiteNumberSchema,
  width: nonNegativeFiniteNumberSchema,
});

const applauseEmbedGestureIntentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pointer-start'),
    clientX: finiteNumberSchema,
    clientY: finiteNumberSchema,
    elapsedMs: nonNegativeFiniteNumberSchema,
    pointerId: pointerIdSchema,
    pointerType: z.string().max(32),
  }),
  z.object({
    kind: z.literal('pointer-move'),
    clientX: finiteNumberSchema,
    clientY: finiteNumberSchema,
    pointerId: pointerIdSchema,
  }),
  z.object({ kind: z.literal('pointer-end'), pointerId: pointerIdSchema }),
  z.object({ kind: z.literal('pointer-cancel'), pointerId: pointerIdSchema }),
  z.object({
    kind: z.literal('key-start'),
    key: activationKeySchema,
    elapsedMs: nonNegativeFiniteNumberSchema,
  }),
  z.object({ kind: z.literal('key-end'), key: activationKeySchema }),
]);

const applauseEmbedStateSchema = z.object({
  busy: z.boolean(),
  disabled: z.boolean(),
  holdState: z.enum(['idle', 'arming', 'active', 'complete']),
});

const hostGesturePayloadSchema = z.object({
  anchor: applauseEmbedAnchorSchema,
  intent: applauseEmbedGestureIntentSchema,
  target: applauseEmbedTargetSchema.optional(),
}).superRefine((payload, context) => {
  const requiresTarget = payload.intent.kind === 'pointer-start'
    || payload.intent.kind === 'key-start';
  if (requiresTarget && !payload.target) {
    context.addIssue({
      code: 'custom',
      path: ['target'],
      message: 'A gesture start requires a target',
    });
  }
  if (!requiresTarget && payload.target) {
    context.addIssue({
      code: 'custom',
      path: ['target'],
      message: 'Only a gesture start can select a target',
    });
  }
});

const hostOwnerFields = {
  channelId: channelIdSchema,
  ownerId: ownerIdSchema,
  revision: revisionSchema,
  source: z.literal(DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE),
};

const embedOwnerFields = {
  channelId: channelIdSchema,
  ownerId: ownerIdSchema,
  revision: revisionSchema,
  source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE),
};

const applauseHostMessageDataSchema = z.discriminatedUnion('type', [
  z.object({
    ...hostOwnerFields,
    type: z.literal('gesture'),
    payload: hostGesturePayloadSchema,
  }),
  z.object({
    ...hostOwnerFields,
    type: z.literal('anchor'),
    payload: applauseEmbedAnchorSchema,
  }),
  z.object({ ...hostOwnerFields, type: z.literal('dismiss') }),
  z.object({ ...hostOwnerFields, type: z.literal('release') }),
]);

const applauseEmbedMessageDataSchema = z.discriminatedUnion('type', [
  z.object({
    channelId: channelIdSchema,
    source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE),
    type: z.literal('ready'),
  }),
  z.object({
    ...embedOwnerFields,
    type: z.literal('state'),
    payload: applauseEmbedStateSchema,
  }),
  z.object({
    ...embedOwnerFields,
    type: z.literal('action'),
    payload: z.object({
      continuous: z.boolean(),
      count: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    }),
  }),
  z.object({
    ...embedOwnerFields,
    type: z.literal('surface'),
    payload: z.object({
      surface: z.enum(['closed', 'feedback', 'auth']),
    }),
  }),
  z.object({
    ...embedOwnerFields,
    type: z.literal('error'),
    payload: z.object({
      code: z.string().min(1).max(128),
      message: z.string().min(1).max(1024),
    }),
  }),
]);

function createLegacyMessageSchema<Message>(messageSchema: z.ZodType<Message>) {
  return z.unknown().transform((value, context): {
    legacyVersion: typeof DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION;
    data: Message;
  } | typeof z.NEVER => {
    const version = z.object({
      version: z.literal(DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION),
    }).safeParse(value);
    const message = messageSchema.safeParse(value);
    if (!version.success || !message.success) {
      const issues = [
        ...(version.success ? [] : version.error.issues),
        ...(message.success ? [] : message.error.issues),
      ];
      for (const issue of issues) {
        context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
      }
      return z.NEVER;
    }
    return {
      legacyVersion: DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION,
      data: message.data,
    };
  });
}

const currentHostMessageEnvelopeSchema = createEnvelopeSchema(
  DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  applauseHostMessageDataSchema,
);
const currentEmbedMessageEnvelopeSchema = createEnvelopeSchema(
  DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  applauseEmbedMessageDataSchema,
);

const applauseHostMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  dataSchema: applauseHostMessageDataSchema,
  persistedSchema: z.union([
    currentHostMessageEnvelopeSchema,
    createLegacyMessageSchema(applauseHostMessageDataSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

const applauseEmbedMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  dataSchema: applauseEmbedMessageDataSchema,
  persistedSchema: z.union([
    currentEmbedMessageEnvelopeSchema,
    createLegacyMessageSchema(applauseEmbedMessageDataSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

export function createApplauseHostGestureMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  anchor: ApplauseEmbedAnchor,
  intent: ApplauseEmbedGestureIntent,
  target?: ApplauseEmbedTarget,
): ApplauseHostGestureMessage {
  return applauseHostMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    type: 'gesture',
    payload: {
      anchor,
      intent,
      ...(target ? { target } : {}),
    },
  }) as ApplauseHostGestureMessage;
}

export function createApplauseHostAnchorMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  anchor: ApplauseEmbedAnchor,
): ApplauseHostAnchorMessage {
  return applauseHostMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    type: 'anchor',
    payload: anchor,
  }) as ApplauseHostAnchorMessage;
}

export function createApplauseHostDismissMessage(
  channelId: string,
  ownerId: string,
  revision: number,
): ApplauseHostDismissMessage {
  return applauseHostMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    type: 'dismiss',
  }) as ApplauseHostDismissMessage;
}

export function createApplauseHostReleaseMessage(
  channelId: string,
  ownerId: string,
  revision: number,
): ApplauseHostReleaseMessage {
  return applauseHostMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    type: 'release',
  }) as ApplauseHostReleaseMessage;
}

export function createApplauseEmbedReadyMessage(
  channelId: string,
): ApplauseEmbedReadyMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'ready',
  }) as ApplauseEmbedReadyMessage;
}

export function createApplauseEmbedStateMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  state: ApplauseEmbedState,
): ApplauseEmbedStateMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'state',
    payload: state,
  }) as ApplauseEmbedStateMessage;
}

export function createApplauseEmbedActionMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  count: number,
  continuous: boolean,
): ApplauseEmbedActionMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'action',
    payload: { count, continuous },
  }) as ApplauseEmbedActionMessage;
}

export function createApplauseEmbedSurfaceMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  surface: ApplauseEmbedSurface,
): ApplauseEmbedSurfaceMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'surface',
    payload: { surface },
  }) as ApplauseEmbedSurfaceMessage;
}

export function createApplauseEmbedErrorMessage(
  channelId: string,
  ownerId: string,
  revision: number,
  message: string,
  code = 'action-error',
): ApplauseEmbedErrorMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'error',
    payload: { code, message },
  }) as ApplauseEmbedErrorMessage;
}

export function encodeApplauseHostMessage(
  message: ApplauseHostMessage,
): ApplauseHostMessageEnvelope {
  return applauseHostMessageCodec.encode(message);
}

export function encodeApplauseEmbedMessage(
  message: ApplauseEmbedMessage,
): ApplauseEmbedMessageEnvelope {
  return applauseEmbedMessageCodec.encode(message);
}

export function decodeApplauseHostMessage(
  value: unknown,
  isAllowedVersion: ApplauseVersionPolicy,
): ApplauseHostMessage | null {
  const decoded = applauseHostMessageCodec.safeDecode(value);
  if (!decoded.success) return null;
  const message = decoded.data.data;
  if (
    message.type === 'gesture'
    && message.payload.target
    && !isAllowedVersion(message.payload.target.version)
  ) return null;
  return message;
}

export function decodeApplauseEmbedMessage(value: unknown): ApplauseEmbedMessage | null {
  const decoded = applauseEmbedMessageCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function isApplauseHostMessage(
  value: unknown,
  isAllowedVersion: ApplauseVersionPolicy,
): boolean {
  return decodeApplauseHostMessage(value, isAllowedVersion) !== null;
}

export function isApplauseEmbedMessage(value: unknown): boolean {
  return decodeApplauseEmbedMessage(value) !== null;
}

export function hasApplauseEmbedMessageSource(value: unknown): boolean {
  return z.union([
    z.object({ source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE) }),
    z.object({
      data: z.object({ source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE) }),
    }),
  ]).safeParse(value).success;
}

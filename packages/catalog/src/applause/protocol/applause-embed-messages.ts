import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE = 'daoyuan-applause-host';
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE = 'daoyuan-applause-embed';
const DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION = 2 as const;
export const DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION = 3 as const;

type ApplauseVersionPolicy = (version: string) => boolean;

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

const applauseEmbedSurfaceSchema = z.enum(['closed', 'feedback', 'auth']);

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
    payload: z.object({ surface: applauseEmbedSurfaceSchema }),
  }),
  z.object({
    ...embedOwnerFields,
    type: z.literal('error'),
    payload: z.object({
      code: z.string().min(1).max(128),
      message: z.string().min(1).max(1024),
      /**
       * Whether trying the action again may succeed. Absent from older iframes;
       * `false` when the action may already have been counted.
       */
      retryable: z.boolean().optional(),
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

export type ApplauseEmbedTarget = z.infer<typeof applauseEmbedTargetSchema>;
export type ApplauseEmbedAnchor = z.infer<typeof applauseEmbedAnchorSchema>;
export type ApplauseEmbedGestureIntent = z.infer<typeof applauseEmbedGestureIntentSchema>;
export type ApplauseEmbedSurface = z.infer<typeof applauseEmbedSurfaceSchema>;
export type ApplauseHostMessage = z.infer<typeof applauseHostMessageDataSchema>;
export type ApplauseEmbedMessage = z.infer<typeof applauseEmbedMessageDataSchema>;

/** The element interaction that every message except `ready` belongs to. */
export type ApplauseMessageOwner = {
  channelId: string;
  ownerId: string;
  revision: number;
};

type MessageBody<Message> = Message extends unknown
  ? Omit<Message, keyof ApplauseMessageOwner | 'source'>
  : never;

export function createApplauseHostMessage(
  { channelId, ownerId, revision }: ApplauseMessageOwner,
  body: MessageBody<ApplauseHostMessage>,
): ApplauseHostMessage {
  // An absent gesture target must not cross realms as an explicit undefined key.
  const normalized = body.type === 'gesture' && body.payload.target === undefined
    ? { ...body, payload: { anchor: body.payload.anchor, intent: body.payload.intent } }
    : body;
  return applauseHostMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_HOST_MESSAGE_SOURCE,
    ...normalized,
  });
}

export function createApplauseEmbedReadyMessage(channelId: string): ApplauseEmbedMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    type: 'ready',
  });
}

export function createApplauseEmbedMessage(
  { channelId, ownerId, revision }: ApplauseMessageOwner,
  body: Exclude<MessageBody<ApplauseEmbedMessage>, { type: 'ready' }>,
): ApplauseEmbedMessage {
  return applauseEmbedMessageDataSchema.parse({
    channelId,
    ownerId,
    revision,
    source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
    ...body,
  });
}

export function encodeApplauseHostMessage(message: ApplauseHostMessage) {
  return applauseHostMessageCodec.encode(message);
}

export function encodeApplauseEmbedMessage(message: ApplauseEmbedMessage) {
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

export function hasApplauseEmbedMessageSource(value: unknown): boolean {
  return z.union([
    z.object({ source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE) }),
    z.object({
      data: z.object({ source: z.literal(DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE) }),
    }),
  ]).safeParse(value).success;
}

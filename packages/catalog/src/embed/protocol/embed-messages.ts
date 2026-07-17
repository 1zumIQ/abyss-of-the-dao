import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const DAOYUAN_EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
export const DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION = 1 as const;
export const DAOYUAN_EMBED_MESSAGE_VERSION = 2 as const;

type MessageBase<TType extends string> = {
  source: typeof DAOYUAN_EMBED_MESSAGE_SOURCE;
  type: TType;
};

type MessageEnvelope<Message> = {
  schemaVersion: typeof DAOYUAN_EMBED_MESSAGE_VERSION;
  data: Message;
};

export type EmbedRouteChangePayload = { path: string };
export type EmbedSharePayload = { path: string };
export type EmbedErrorPayload = { message: string; path?: string };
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
export type DaoyuanEmbedMessageType = DaoyuanEmbedMessage['type'];
export type DaoyuanEmbedMessageEnvelope = MessageEnvelope<DaoyuanEmbedMessage>;
export type IframeToParentEmbedMessageEnvelope = MessageEnvelope<IframeToParentEmbedMessage>;
export type ParentToIframeEmbedMessageEnvelope = MessageEnvelope<ParentToIframeEmbedMessage>;

const controlCharacterPattern = /\p{Cc}/u;

function isInternalEmbedPath(path: string): boolean {
  return path.startsWith('/')
    && !path.startsWith('//')
    && !path.includes('\\')
    && !controlCharacterPattern.test(path);
}

const embedPathSchema = z.string()
  .min(1)
  .max(8192)
  .refine(isInternalEmbedPath, {
    message: 'Expected an internal path without scheme-relative, backslash, or control characters',
  });
const messageBaseFields = {
  source: z.literal(DAOYUAN_EMBED_MESSAGE_SOURCE),
};

const daoyuanEmbedMessageDataSchema = z.discriminatedUnion('type', [
  z.object({ ...messageBaseFields, type: z.literal('ready') }),
  z.object({ ...messageBaseFields, type: z.literal('close') }),
  z.object({
    ...messageBaseFields,
    type: z.literal('route-change'),
    payload: z.object({ path: embedPathSchema }),
  }),
  z.object({
    ...messageBaseFields,
    type: z.literal('share'),
    payload: z.object({ path: embedPathSchema }).optional(),
  }),
  z.object({
    ...messageBaseFields,
    type: z.literal('error'),
    payload: z.object({
      message: z.string().min(1).max(1024),
      path: embedPathSchema.optional(),
    }),
  }),
  z.object({ ...messageBaseFields, type: z.literal('close-request') }),
  z.object({ ...messageBaseFields, type: z.literal('focus-request') }),
]);

const currentEmbedMessageEnvelopeSchema = createEnvelopeSchema(
  DAOYUAN_EMBED_MESSAGE_VERSION,
  daoyuanEmbedMessageDataSchema,
);

const legacyEmbedMessageSchema = z.unknown().transform((value, context): {
  legacyVersion: typeof DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION;
  data: DaoyuanEmbedMessage;
} | typeof z.NEVER => {
  const version = z.object({
    version: z.literal(DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION),
  }).safeParse(value);
  const message = daoyuanEmbedMessageDataSchema.safeParse(value);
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
    legacyVersion: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
    data: message.data,
  };
});

const daoyuanEmbedMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION,
  dataSchema: daoyuanEmbedMessageDataSchema,
  persistedSchema: z.union([
    currentEmbedMessageEnvelopeSchema,
    legacyEmbedMessageSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

export function createEmbedReadyMessage(): EmbedReadyMessage {
  return createMessage('ready') as EmbedReadyMessage;
}

export function createEmbedCloseMessage(): EmbedCloseMessage {
  return createMessage('close') as EmbedCloseMessage;
}

export function createEmbedRouteChangeMessage(path: string): EmbedRouteChangeMessage {
  return daoyuanEmbedMessageDataSchema.parse({
    ...createMessage('route-change'),
    payload: { path },
  }) as EmbedRouteChangeMessage;
}

export function createEmbedShareMessage(path?: string): EmbedShareMessage {
  return daoyuanEmbedMessageDataSchema.parse(
    path
      ? { ...createMessage('share'), payload: { path } }
      : createMessage('share'),
  ) as EmbedShareMessage;
}

export function createEmbedErrorMessage(message: string, path?: string): EmbedErrorMessage {
  return daoyuanEmbedMessageDataSchema.parse({
    ...createMessage('error'),
    payload: path ? { message, path } : { message },
  }) as EmbedErrorMessage;
}

export function createEmbedCloseRequestMessage(): EmbedCloseRequestMessage {
  return createMessage('close-request') as EmbedCloseRequestMessage;
}

export function createEmbedFocusRequestMessage(): EmbedFocusRequestMessage {
  return createMessage('focus-request') as EmbedFocusRequestMessage;
}

export function encodeDaoyuanEmbedMessage(
  message: DaoyuanEmbedMessage,
): DaoyuanEmbedMessageEnvelope {
  return daoyuanEmbedMessageCodec.encode(message);
}

export function decodeDaoyuanEmbedMessage(value: unknown): DaoyuanEmbedMessage | null {
  const decoded = daoyuanEmbedMessageCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function decodeIframeToParentEmbedMessage(
  value: unknown,
): IframeToParentEmbedMessage | null {
  const message = decodeDaoyuanEmbedMessage(value);
  if (!message) return null;
  return message.type === 'ready'
    || message.type === 'close'
    || message.type === 'route-change'
    || message.type === 'share'
    || message.type === 'error'
    ? message
    : null;
}

export function decodeParentToIframeEmbedMessage(
  value: unknown,
): ParentToIframeEmbedMessage | null {
  const message = decodeDaoyuanEmbedMessage(value);
  return message?.type === 'close-request' || message?.type === 'focus-request'
    ? message
    : null;
}

export function isDaoyuanEmbedMessage(value: unknown): boolean {
  return decodeDaoyuanEmbedMessage(value) !== null;
}

export function isIframeToParentEmbedMessage(value: unknown): boolean {
  return decodeIframeToParentEmbedMessage(value) !== null;
}

export function isParentToIframeEmbedMessage(value: unknown): boolean {
  return decodeParentToIframeEmbedMessage(value) !== null;
}

function createMessage<TType extends DaoyuanEmbedMessageType>(type: TType): {
  source: typeof DAOYUAN_EMBED_MESSAGE_SOURCE;
  type: TType;
} {
  return {
    source: DAOYUAN_EMBED_MESSAGE_SOURCE,
    type,
  };
}

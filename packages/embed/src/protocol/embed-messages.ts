import { createVersionedMessageCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

export const DAOYUAN_EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
export const DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION = 1 as const;
export const DAOYUAN_EMBED_MESSAGE_VERSION = 2 as const;

/**
 * The paths a Wiki embed reports when its content is missing or failed to
 * render. Shipped hosts compare them, so they do not change.
 */
export const WIKI_EMBED_NOT_FOUND_PATH = '/embed/not-found';
export const WIKI_EMBED_ERROR_PATH = '/embed/error';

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
const source = z.literal(DAOYUAN_EMBED_MESSAGE_SOURCE);
const pathPayload = z.object({ path: embedPathSchema });
const routeChange = z.object({ source, type: z.literal('route-change'), payload: pathPayload });
const share = z.object({ source, type: z.literal('share'), payload: pathPayload.optional() });
const errorMessage = z.object({
  source,
  type: z.literal('error'),
  payload: z.object({ message: z.string().min(1).max(1024), path: embedPathSchema.optional() }),
});

const iframeEvents = [
  z.object({ source, type: z.literal('ready') }),
  z.object({ source, type: z.literal('close') }),
  routeChange,
  share,
  errorMessage,
] as const;
const parentRequests = [
  z.object({ source, type: z.literal('close-request') }),
  z.object({ source, type: z.literal('focus-request') }),
] as const;

export type IframeToParentEmbedMessage = z.output<(typeof iframeEvents)[number]>;
type ParentToIframeEmbedMessage = z.output<(typeof parentRequests)[number]>;
export type DaoyuanEmbedMessage = IframeToParentEmbedMessage | ParentToIframeEmbedMessage;

const daoyuanEmbedMessageCodec = createVersionedMessageCodec({
  schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION,
  legacyVersion: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
  dataSchema: z.discriminatedUnion('type', [...iframeEvents, ...parentRequests]),
});

function isParentRequest(message: DaoyuanEmbedMessage): message is ParentToIframeEmbedMessage {
  return parentRequests.some((request) => request.shape.type.value === message.type);
}

export function createEmbedReadyMessage() {
  return createMessage('ready');
}

export function createEmbedCloseMessage() {
  return createMessage('close');
}

export function createEmbedRouteChangeMessage(path: string) {
  return routeChange.parse({
    ...createMessage('route-change'),
    payload: { path },
  });
}

export function createEmbedShareMessage(path?: string) {
  return share.parse(
    path
      ? { ...createMessage('share'), payload: { path } }
      : createMessage('share'),
  );
}

export function createEmbedErrorMessage(message: string, path?: string) {
  return errorMessage.parse({
    ...createMessage('error'),
    payload: path ? { message, path } : { message },
  });
}

export function createEmbedCloseRequestMessage() {
  return createMessage('close-request');
}

export function createEmbedFocusRequestMessage() {
  return createMessage('focus-request');
}

export const encodeDaoyuanEmbedMessage = daoyuanEmbedMessageCodec.encode;

export function decodeDaoyuanEmbedMessage(value: unknown): DaoyuanEmbedMessage | null {
  const decoded = daoyuanEmbedMessageCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function decodeIframeToParentEmbedMessage(
  value: unknown,
): IframeToParentEmbedMessage | null {
  const message = decodeDaoyuanEmbedMessage(value);
  return message && !isParentRequest(message) ? message : null;
}

export function decodeParentToIframeEmbedMessage(
  value: unknown,
): ParentToIframeEmbedMessage | null {
  const message = decodeDaoyuanEmbedMessage(value);
  return message && isParentRequest(message) ? message : null;
}

function createMessage<Type extends DaoyuanEmbedMessage['type']>(type: Type) {
  return {
    source: DAOYUAN_EMBED_MESSAGE_SOURCE,
    type,
  } as const;
}

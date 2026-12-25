import { DAOYUAN_EMBED_MESSAGE_SOURCE } from '@daoyuan/embed/protocol/messages';
import type { EmbedFrameFallbackReason } from '@daoyuan/embed/host/frame-copy';
import * as z from 'zod';
import type { EmbedFrameFailureReason } from './embed-frame-state';

const MAX_LABEL_LENGTH = 64;

/** What the host page observed about one embed load, for the fallback and local diagnostics. */
export type EmbedFrameEvidence = {
  /**
   * The iframe fired `load`. Browsers also fire it for network, CSP and error
   * pages, so this never proves the DaoYuan page arrived; only messages do.
   */
  loadEventFired: boolean;
  /** Payload of an `error` message the embedded page sent. */
  reported?: { message: string; path?: string };
  /** Messages from the trusted frame that carried the embed source but could not be decoded. */
  incompatible?: { count: number; schemaVersion: string; type: string };
};

const embedMessageShapeSchema = z.union([
  z.object({
    schemaVersion: z.unknown().optional(),
    data: z.object({ source: z.literal(DAOYUAN_EMBED_MESSAGE_SOURCE), type: z.unknown().optional() }),
  }),
  z.object({
    version: z.unknown().optional(),
    source: z.literal(DAOYUAN_EMBED_MESSAGE_SOURCE),
    type: z.unknown().optional(),
  }),
]);

function label(value: unknown): string {
  if (value === undefined) return 'missing';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.length > 0) {
    return value.length > MAX_LABEL_LENGTH ? `${value.slice(0, MAX_LABEL_LENGTH)}…` : value;
  }
  return 'invalid';
}

/**
 * Bounded envelope facts of an undecodable message, or `undefined` when the value
 * is not an embed message at all. Payload content is never copied.
 */
export function describeIncompatibleEmbedMessage(
  value: unknown,
): { schemaVersion: string; type: string } | undefined {
  const parsed = embedMessageShapeSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const shape = parsed.data;
  return 'data' in shape
    ? { schemaVersion: label(shape.schemaVersion), type: label(shape.data.type) }
    : { schemaVersion: label(shape.version), type: label(shape.type) };
}

export function recordIncompatibleEmbedMessage(
  evidence: EmbedFrameEvidence,
  message: { schemaVersion: string; type: string },
): void {
  evidence.incompatible = {
    count: (evidence.incompatible?.count ?? 0) + 1,
    ...message,
  };
}

/** The most specific explanation the evidence supports. */
export function embedFrameFallbackReason(
  failure: EmbedFrameFailureReason,
  evidence: EmbedFrameEvidence,
): EmbedFrameFallbackReason {
  if (failure === 'load-timeout' && evidence.incompatible) return 'incompatible-messages';
  return failure;
}

export function formatEmbedFrameEvidence(
  failure: EmbedFrameFailureReason,
  evidence: EmbedFrameEvidence,
  context: { src: string; readyTimeoutMs: number },
): Record<string, string | number | boolean> {
  return {
    reason: embedFrameFallbackReason(failure, evidence),
    failure,
    target: describeFrameTarget(context.src),
    loadEventFired: evidence.loadEventFired,
    readyTimeoutMs: context.readyTimeoutMs,
    ...(evidence.reported ? {
      reportedMessage: evidence.reported.message,
      reportedPath: evidence.reported.path ?? 'unavailable',
    } : {}),
    ...(evidence.incompatible ? {
      incompatibleMessages: evidence.incompatible.count,
      incompatibleSchemaVersion: evidence.incompatible.schemaVersion,
      incompatibleType: evidence.incompatible.type,
    } : {}),
  };
}

/** The source's origin and path, without its query; an untrusted or missing source has none. */
function describeFrameTarget(src: string): string {
  try {
    const url = new URL(src);
    return `${url.origin}${url.pathname}`;
  } catch {
    return 'unavailable';
  }
}

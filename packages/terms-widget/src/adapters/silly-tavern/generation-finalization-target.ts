import type { GenerationEndedSignal } from './tavern-event-bridge';

type GenerationFinalizationTarget<TRoot> = {
  messageId: number;
  root: TRoot;
};

type GenerationFinalizationTargetOptions<TRoot> = {
  signal: GenerationEndedSignal;
  activeMessageId?: number;
  resolveRoot(messageId: number): TRoot | undefined;
};

/**
 * Resolves an untrusted host generation-end hint to a live message root.
 *
 * SillyTavern versions differ at this boundary: some integrations describe
 * the payload as a message id, while current core emits `chat.length` (the
 * next/end-exclusive id). A live exact target is stronger evidence than the
 * controller's cached active id; otherwise the end-exclusive target is tried.
 * The active id is only a recovery source when the host supplied no usable
 * hint, so an unrelated valid hint cannot hydrate a stale message.
 */
export function resolveGenerationFinalizationTarget<TRoot>(
  options: GenerationFinalizationTargetOptions<TRoot>,
): GenerationFinalizationTarget<TRoot> | undefined {
  for (const messageId of finalizationCandidates(options.signal, options.activeMessageId)) {
    const root = options.resolveRoot(messageId);
    if (root !== undefined) {
      return { messageId, root };
    }
  }
  return undefined;
}

function finalizationCandidates(
  signal: GenerationEndedSignal,
  activeMessageId: number | undefined,
): number[] {
  const messageIdHint = normalizeHostMessageId(signal.messageIdHint);
  if (messageIdHint === undefined) {
    return activeMessageId !== undefined && Number.isInteger(activeMessageId) ? [activeMessageId] : [];
  }

  // Prefer the host's exact id when it resolves to a live eligible root. For
  // current SillyTavern `chat.length`, that id is end-exclusive and therefore
  // has no root; the next candidate then resolves the actual final message.
  return messageIdHint > 0 ? [messageIdHint, messageIdHint - 1] : [messageIdHint];
}

function normalizeHostMessageId(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}

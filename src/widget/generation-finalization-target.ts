import type { GenerationEndedSignal } from './tavern-event-bridge';

export type GenerationFinalizationSource =
  | 'active-stream'
  | 'event-hint'
  | 'end-exclusive-hint';

export type GenerationFinalizationTarget<TRoot> = {
  messageId: number;
  root: TRoot;
  source: GenerationFinalizationSource;
};

export type GenerationFinalizationTargetOptions<TRoot> = {
  signal: GenerationEndedSignal;
  activeMessageId?: number;
  resolveRoot(messageId: number): TRoot | undefined;
};

type Candidate = {
  messageId: number;
  source: GenerationFinalizationSource;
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
  for (const candidate of finalizationCandidates(options.signal, options.activeMessageId)) {
    const root = options.resolveRoot(candidate.messageId);
    if (root !== undefined) {
      return { ...candidate, root };
    }
  }
  return undefined;
}

function finalizationCandidates(
  signal: GenerationEndedSignal,
  activeMessageId: number | undefined,
): Candidate[] {
  const messageIdHint = normalizeHostMessageId(signal.messageIdHint);
  const candidates: Candidate[] = [];
  const seen = new Set<number>();
  const add = (messageId: number | undefined, source: GenerationFinalizationSource): void => {
    if (messageId === undefined || !Number.isInteger(messageId) || seen.has(messageId)) {
      return;
    }
    seen.add(messageId);
    candidates.push({ messageId, source });
  };

  if (messageIdHint === undefined) {
    add(activeMessageId, 'active-stream');
    return candidates;
  }

  // Prefer the host's exact id when it resolves to a live eligible root. For
  // current SillyTavern `chat.length`, that id is end-exclusive and therefore
  // has no root; the next candidate then resolves the actual final message.
  add(messageIdHint, 'event-hint');
  if (messageIdHint > 0) {
    add(messageIdHint - 1, 'end-exclusive-hint');
  }

  return candidates;
}

function normalizeHostMessageId(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}

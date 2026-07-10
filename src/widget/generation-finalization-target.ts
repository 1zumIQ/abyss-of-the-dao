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
 * next/end-exclusive id). The active stream is authoritative only when it is
 * compatible with that hint; every fallback must still resolve to a live root.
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

  const activeMatchesHint = activeMessageId !== undefined && (
    messageIdHint === undefined
    || messageIdHint === activeMessageId
    || messageIdHint === activeMessageId + 1
  );

  if (activeMatchesHint) {
    add(activeMessageId, 'active-stream');
  }
  add(messageIdHint, 'event-hint');
  if (messageIdHint !== undefined && messageIdHint > 0) {
    add(messageIdHint - 1, 'end-exclusive-hint');
  }
  // Last-resort recovery when the host hint is absent or unrelated. Root
  // validation prevents a detached/stale active id from being accepted.
  add(activeMessageId, 'active-stream');

  return candidates;
}

function normalizeHostMessageId(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}

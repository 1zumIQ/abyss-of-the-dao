export type EmbedFrameFailureReason =
  | 'missing-source'
  | 'untrusted-source'
  | 'load-error'
  | 'load-timeout';

export type EmbedFrameState =
  | { kind: 'loading'; src: string }
  | { kind: 'ready'; src: string }
  | { kind: 'fallback'; reason: EmbedFrameFailureReason };

export type EmbedFrameStateInput = {
  requestedSrc: string;
  trustedSrc: string | undefined;
  ready: boolean;
  failure?: EmbedFrameFailureReason;
};

/**
 * Total state resolver: every input maps to visible iframe chrome or a visible
 * fallback. There is intentionally no empty/transparent presentation state.
 */
export function resolveEmbedFrameState({
  requestedSrc,
  trustedSrc,
  ready,
  failure,
}: EmbedFrameStateInput): EmbedFrameState {
  if (failure) {
    return { kind: 'fallback', reason: failure };
  }
  if (!requestedSrc) {
    return { kind: 'fallback', reason: 'missing-source' };
  }
  if (!trustedSrc) {
    return { kind: 'fallback', reason: 'untrusted-source' };
  }
  return ready ? { kind: 'ready', src: trustedSrc } : { kind: 'loading', src: trustedSrc };
}

import type { EmbedFrameFallbackReason } from '@daoyuan/embed/host/frame-copy';

/** What the frame itself observes; incompatible messages are concluded from evidence later. */
export type EmbedFrameFailureReason = Exclude<EmbedFrameFallbackReason, 'incompatible-messages'>;

export type EmbedFrameState =
  | { kind: 'loading'; src: string }
  | { kind: 'ready'; src: string }
  | { kind: 'fallback'; reason: EmbedFrameFailureReason };

type EmbedFrameStateInput = {
  requestedSrc: string;
  trustedSrc: string | undefined;
  ready: boolean;
  failure?: EmbedFrameFailureReason;
};

type EmbedSourceResolution =
  | { kind: 'accepted'; src: string }
  | {
      kind: 'rejected';
      reason: Extract<EmbedFrameFailureReason, 'missing-source' | 'untrusted-source'>;
    };

export function shouldShowEmbedFailureDiagnostics(
  reason: EmbedFrameFailureReason,
): boolean {
  return reason === 'load-error' || reason === 'embed-error' || reason === 'load-timeout';
}

export function resolveEmbedSource(
  requestedSrc: string,
  trustedSrc: string | undefined,
): EmbedSourceResolution {
  if (!requestedSrc.trim()) {
    return { kind: 'rejected', reason: 'missing-source' };
  }
  if (!trustedSrc) {
    return { kind: 'rejected', reason: 'untrusted-source' };
  }
  return { kind: 'accepted', src: trustedSrc };
}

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
  const source = resolveEmbedSource(requestedSrc, trustedSrc);
  if (source.kind === 'rejected') {
    return { kind: 'fallback', reason: source.reason };
  }
  return ready ? { kind: 'ready', src: source.src } : { kind: 'loading', src: source.src };
}

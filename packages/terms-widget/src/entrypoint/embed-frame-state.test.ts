// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  resolveEmbedFrameState,
  resolveEmbedSource,
  shouldShowEmbedFailureDiagnostics,
} from './embed-frame-state';

describe('resolveEmbedSource', () => {
  it('classifies empty and whitespace-only values as missing', () => {
    expect(resolveEmbedSource('', undefined))
      .toEqual({ kind: 'rejected', reason: 'missing-source' });
    expect(resolveEmbedSource('   ', undefined))
      .toEqual({ kind: 'rejected', reason: 'missing-source' });
  });

  it('reserves untrusted-source for non-empty rejected URLs', () => {
    expect(resolveEmbedSource('https://evil.example/embed', undefined))
      .toEqual({ kind: 'rejected', reason: 'untrusted-source' });
  });
});

describe('resolveEmbedFrameState', () => {
  it('maps every source failure to an explicit fallback state', () => {
    expect(resolveEmbedFrameState({
      requestedSrc: '',
      trustedSrc: undefined,
      ready: false,
    })).toEqual({ kind: 'fallback', reason: 'missing-source' });

    expect(resolveEmbedFrameState({
      requestedSrc: 'https://evil.example/embed',
      trustedSrc: undefined,
      ready: false,
    })).toEqual({ kind: 'fallback', reason: 'untrusted-source' });

    expect(resolveEmbedFrameState({
      requestedSrc: 'https://daoyuan.mayuworld.com/embed/v52/characters/x',
      trustedSrc: 'https://daoyuan.mayuworld.com/embed/v52/characters/x',
      ready: false,
      failure: 'load-error',
    })).toEqual({ kind: 'fallback', reason: 'load-error' });

    expect(resolveEmbedFrameState({
      requestedSrc: 'https://daoyuan.mayuworld.com/embed/v52/characters/x',
      trustedSrc: 'https://daoyuan.mayuworld.com/embed/v52/characters/x',
      ready: false,
      failure: 'load-timeout',
    })).toEqual({ kind: 'fallback', reason: 'load-timeout' });
  });

  it('distinguishes loading and ready iframe states', () => {
    const src = 'https://daoyuan.mayuworld.com/embed/v52/characters/x';

    expect(resolveEmbedFrameState({
      requestedSrc: src,
      trustedSrc: src,
      ready: false,
    })).toEqual({ kind: 'loading', src });

    expect(resolveEmbedFrameState({
      requestedSrc: src,
      trustedSrc: src,
      ready: true,
    })).toEqual({ kind: 'ready', src });
  });
});

describe('shouldShowEmbedFailureDiagnostics', () => {
  it('limits remote diagnostics to protocol readiness failures', () => {
    expect(shouldShowEmbedFailureDiagnostics('load-error')).toBe(true);
    expect(shouldShowEmbedFailureDiagnostics('load-timeout')).toBe(true);
    expect(shouldShowEmbedFailureDiagnostics('missing-source')).toBe(false);
    expect(shouldShowEmbedFailureDiagnostics('untrusted-source')).toBe(false);
  });
});

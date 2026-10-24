import { describe, expect, it } from 'vitest';
import {
  describeIncompatibleEmbedMessage,
  embedFrameFallbackReason,
} from './embed-frame-evidence';

describe('embed frame evidence', () => {
  it('describes undecodable embed envelopes by bounded version and type only', () => {
    expect(describeIncompatibleEmbedMessage({
      schemaVersion: 9,
      data: { source: 'daoyuan-embed', type: 'resize', payload: { secret: 'x' } },
    })).toEqual({ schemaVersion: '9', type: 'resize' });
    expect(describeIncompatibleEmbedMessage({ source: 'daoyuan-embed', type: 'ready' }))
      .toEqual({ schemaVersion: 'missing', type: 'ready' });
    expect(describeIncompatibleEmbedMessage({
      source: 'daoyuan-embed', version: {}, type: 'x'.repeat(100),
    })).toEqual({ schemaVersion: 'invalid', type: `${'x'.repeat(64)}…` });
  });

  it('ignores messages that are not embed messages', () => {
    expect(describeIncompatibleEmbedMessage({ source: 'other', type: 'ready' })).toBeUndefined();
    expect(describeIncompatibleEmbedMessage('ready')).toBeUndefined();
  });

  it('refines a timeout only by undecodable frame messages', () => {
    expect(embedFrameFallbackReason('embed-error', { loadEventFired: true })).toBe('embed-error');
    expect(embedFrameFallbackReason('load-timeout', { loadEventFired: false })).toBe('load-timeout');
    expect(embedFrameFallbackReason('load-timeout', { loadEventFired: true })).toBe('load-timeout');
    expect(embedFrameFallbackReason('load-timeout', {
      loadEventFired: false,
      incompatible: { count: 2, schemaVersion: '3', type: 'ready' },
    })).toBe('incompatible-messages');
  });
});

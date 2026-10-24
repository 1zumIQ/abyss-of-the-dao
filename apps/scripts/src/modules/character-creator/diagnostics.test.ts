import { afterEach, describe, expect, it } from 'vitest';
import { creatorFailureOf } from './diagnostics';
import { OpeningStorageError } from './persistence/chat-draft';

afterEach(() => { document.body.replaceChildren(); });

describe('creator failure diagnostics', () => {
  it('keeps errors raised in the Tavern window realm, including their causes', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const tavern = frame.contentWindow as Window & typeof globalThis;
    const denied = new tavern.DOMException('Storage access denied', 'SecurityError');
    const helper = new tavern.Error('Helper rejected the write', { cause: denied });
    expect(helper instanceof Error).toBe(false);

    const storage = creatorFailureOf(new OpeningStorageError('unavailable', 'Could not reset the current chat draft.', { cause: helper }),
      'The operation did not complete. Retry.', { operation: 'reset-draft', outcome: 'draft-unchanged' });
    expect(storage.diagnostic).toContain('cause.1: Error: Helper rejected the write');
    expect(storage.diagnostic).toContain('cause.2: SecurityError: Storage access denied');

    const direct = creatorFailureOf(helper, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    expect(direct.diagnostic).toContain('error: Error: Helper rejected the write');
  });

  it('states the build identity, which only a built creator knows', () => {
    const failure = creatorFailureOf(new OpeningStorageError('unavailable', 'The browser did not allow saving this chat draft. Export a backup first.'), 'The operation did not complete. Retry.', { operation: 'save-draft', outcome: 'draft-not-saved' });
    expect(failure.diagnostic).toContain('build.id: unavailable');
    expect(failure.diagnostic).toContain('build.workshopOrigin: unavailable');
  });
});

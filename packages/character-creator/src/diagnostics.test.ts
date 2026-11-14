import { afterEach, describe, expect, it, vi } from 'vitest';
import { creatorFailureOf } from './diagnostics';
import { OpeningStorageError } from './persistence/chat-draft';

afterEach(() => { document.body.replaceChildren(); });

describe('creator failure diagnostics', () => {
  it('keeps errors raised in the Tavern window realm, including their causes', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('edit-draft failed'), helper);
  });

  it('logs an unreported failure once with the trace its diagnostic shows', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Unexpected creator state');
    const first = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    const again = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    const trace = /\[trace=([0-9a-f]{32})\]/u.exec(String(errors.mock.calls[0]?.[0]))?.[1];
    expect(errors).toHaveBeenCalledOnce();
    expect(first.diagnostic).toContain(`trace: ${trace}`);
    expect(again.diagnostic).toContain(`trace: ${trace}`);
    errors.mockRestore();
  });

  it('states the build identity, which only a built creator knows', () => {
    const failure = creatorFailureOf(new OpeningStorageError('unavailable', 'The browser did not allow saving this chat draft. Export a backup first.'), 'The operation did not complete. Retry.', { operation: 'save-draft', outcome: 'draft-not-saved' });
    expect(failure.diagnostic).toContain('build.id: unavailable');
    expect(failure.diagnostic).toContain('build.workshopOrigin: unavailable');
  });
});

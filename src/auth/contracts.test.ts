import {
  AUTH_POPUP_MESSAGE_TYPE,
  isAuthResultMessage,
  resolveAuthResultMessage,
} from './contracts';

describe('auth result messages', () => {
  it('resolves a generic callback failure against the pending auth surface', () => {
    expect(resolveAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      error: 'failed',
    }, 'settings')).toEqual({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'settings',
      error: 'failed',
    });
  });

  it('rejects a callback result for a different pending surface', () => {
    expect(resolveAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      surface: 'prompt',
      error: 'failed',
    }, 'settings')).toBeNull();
  });

  it('requires successful results to carry their server-validated surface', () => {
    expect(isAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
    })).toBe(false);
  });
});

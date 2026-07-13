import { isOAuthCallbackQueryValid } from './callback-query';

describe('OAuth callback query validation', () => {
  it('accepts a standard denied authorization response with error_uri', () => {
    const params = new URLSearchParams({
      error: 'access_denied',
      error_description: 'The user denied the request',
      error_uri: 'https://discord.com/developers/docs/topics/oauth2',
      state: 'state_12345678901234567890123456789012',
      'x-vercel-protection-bypass': 'preview-secret',
    });
    const expectedCallbackQuery = new URLSearchParams({
      'x-vercel-protection-bypass': 'preview-secret',
    });

    expect(isOAuthCallbackQueryValid(params, expectedCallbackQuery)).toBe(true);
  });

  it('rejects an unexpected callback parameter', () => {
    const params = new URLSearchParams({
      error: 'access_denied',
      state: 'state_12345678901234567890123456789012',
      unexpected: 'value',
    });

    expect(isOAuthCallbackQueryValid(params, new URLSearchParams())).toBe(false);
  });
});

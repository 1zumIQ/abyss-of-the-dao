import { describe, expect, it } from 'vitest';
import { parseOAuthCallbackQuery } from './callback-query';

const STATE = 'state_12345678901234567890123456789012';

describe('Discord OAuth callback query parsing', () => {
  it('parses a successful authorization response and ignores provider extension parameters', () => {
    const params = new URLSearchParams({
      code: 'discord-code',
      state: STATE,
      iss: 'https://discord.com',
    });

    expect(parseOAuthCallbackQuery(params)).toEqual({
      kind: 'success',
      state: STATE,
      code: 'discord-code',
    });
  });

  it('parses a denied authorization response with optional error metadata', () => {
    const params = new URLSearchParams({
      error: 'access_denied',
      error_description: 'The user denied the request',
      error_uri: 'https://discord.com/developers/docs/topics/oauth2',
      state: STATE,
    });

    expect(parseOAuthCallbackQuery(params)).toEqual({
      kind: 'error',
      state: STATE,
      error: 'access_denied',
    });
  });

  it('retains a trustworthy state when the OAuth result shape is invalid', () => {
    const params = new URLSearchParams({ code: 'discord-code', error: 'access_denied', state: STATE });

    expect(parseOAuthCallbackQuery(params)).toEqual({ kind: 'invalid', state: STATE });
  });

  it.each(['state', 'code', 'error', 'error_description', 'error_uri'])(
    'rejects a repeated %s parameter',
    (name) => {
      const errorResponse = name === 'error' || name === 'error_description' || name === 'error_uri';
      const params = errorResponse
        ? new URLSearchParams({ error: 'access_denied', state: STATE })
        : new URLSearchParams({ code: 'discord-code', state: STATE });
      if (!params.has(name)) params.set(name, 'first');
      expect(parseOAuthCallbackQuery(params).kind).toBe(errorResponse ? 'error' : 'success');

      params.append(name, 'duplicate');

      expect(parseOAuthCallbackQuery(params).kind).toBe('invalid');
    },
  );

  it('does not expose an invalid state as recoverable context', () => {
    expect(parseOAuthCallbackQuery(new URLSearchParams({ code: 'discord-code', state: 'short' })))
      .toEqual({ kind: 'invalid' });
  });
});

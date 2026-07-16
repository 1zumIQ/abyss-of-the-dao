import 'server-only';

const OAUTH_STATE_PATTERN = /^[A-Za-z0-9_-]{32,64}$/u;
const SINGLE_VALUE_PARAMETERS = ['state', 'code', 'error', 'error_description', 'error_uri'] as const;

export type OAuthCallbackQuery =
  | { kind: 'success'; state: string; code: string }
  | { kind: 'error'; state: string; error: string }
  | { kind: 'invalid'; state?: string };

function singleValue(params: URLSearchParams, name: string): string | undefined {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : undefined;
}

export function parseOAuthCallbackQuery(params: URLSearchParams): OAuthCallbackQuery {
  const state = singleValue(params, 'state');
  const recoverableState = state && OAUTH_STATE_PATTERN.test(state) ? state : undefined;
  if (
    !recoverableState
    || SINGLE_VALUE_PARAMETERS.some((name) => params.getAll(name).length > 1)
  ) return { kind: 'invalid', ...(recoverableState ? { state: recoverableState } : {}) };

  const code = singleValue(params, 'code');
  const error = singleValue(params, 'error');
  if (code && !error) return { kind: 'success', state: recoverableState, code };
  if (error && !code) return { kind: 'error', state: recoverableState, error };
  return { kind: 'invalid', state: recoverableState };
}

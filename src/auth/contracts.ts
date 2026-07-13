export const AUTH_SESSION_CHANNEL_NAME = 'daoyuan:auth:v1';
export const AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result:v1';
export const AUTH_POPUP_MESSAGE_TYPE = 'daoyuan:discord-auth-result:v1';

export type AuthProfile = {
  username: string;
  displayName: string;
  avatarUrl: '/api/auth/discord/avatar' | null;
};

export type AuthSessionResponse =
  | { authenticated: false }
  | {
    authenticated: true;
    profile: AuthProfile;
    sessionKey: string;
    expiresAt: string;
  };

export type AuthSurface = 'settings' | 'prompt' | 'embed';
export type AuthWindowMode = 'popup' | 'redirect';

export type AuthResultMessage = {
  type: typeof AUTH_POPUP_MESSAGE_TYPE;
  ok: boolean;
  surface: AuthSurface;
  grant?: string;
  error?: 'cancelled' | 'failed';
};

export type AuthSessionBroadcast = {
  schemaVersion: 1;
  type: 'session-changed';
};

export function isAuthResultMessage(value: unknown): value is AuthResultMessage {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<AuthResultMessage>;
  if (
    candidate.type !== AUTH_POPUP_MESSAGE_TYPE
    || typeof candidate.ok !== 'boolean'
    || (candidate.surface !== 'settings'
      && candidate.surface !== 'prompt'
      && candidate.surface !== 'embed')
  ) return false;
  if (candidate.grant !== undefined && typeof candidate.grant !== 'string') return false;
  if (
    candidate.error !== undefined
    && candidate.error !== 'cancelled'
    && candidate.error !== 'failed'
  ) return false;
  return true;
}

export function isAuthSessionResponse(value: unknown): value is AuthSessionResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<AuthSessionResponse>;
  if (candidate.authenticated === false) {
    return Object.keys(candidate).length === 1;
  }
  if (candidate.authenticated !== true) return false;
  const authenticated = candidate as Extract<AuthSessionResponse, { authenticated: true }>;
  return typeof authenticated.sessionKey === 'string'
    && authenticated.sessionKey.length >= 16
    && typeof authenticated.expiresAt === 'string'
    && typeof authenticated.profile === 'object'
    && authenticated.profile !== null
    && typeof authenticated.profile.username === 'string'
    && typeof authenticated.profile.displayName === 'string'
    && (authenticated.profile.avatarUrl === null
      || authenticated.profile.avatarUrl === '/api/auth/discord/avatar');
}

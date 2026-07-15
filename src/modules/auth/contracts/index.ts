export const AUTH_SESSION_CHANNEL_NAME = 'daoyuan:auth:v1';
export const AUTH_RESULT_CHANNEL_NAME = 'daoyuan:auth-result-channel:v1';
export const AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result:v1';
export const AUTH_PENDING_REDIRECT_STORAGE_KEY = 'daoyuan:auth-pending-redirect:v1';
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
export type AuthStatus = 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';

export type AuthPromptReason = 'required' | 'expired';

export type AuthPromptState = {
  open: boolean;
  reason: AuthPromptReason;
  error?: string;
  notice?: string;
};

export function isAuthSurface(value: unknown): value is AuthSurface {
  return value === 'settings' || value === 'prompt' || value === 'embed';
}

export function isAuthWindowMode(value: unknown): value is AuthWindowMode {
  return value === 'popup' || value === 'redirect';
}

export function isAuthSessionKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/u.test(value);
}

export function isAuthRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/u.test(value);
}

export type AuthResultMessage =
  | {
    type: typeof AUTH_POPUP_MESSAGE_TYPE;
    ok: true;
    surface: AuthSurface;
    grant?: string;
  }
  | {
    type: typeof AUTH_POPUP_MESSAGE_TYPE;
    ok: false;
    surface?: AuthSurface;
    error: 'cancelled' | 'failed';
  };

export type ResolvedAuthResultMessage = AuthResultMessage & { surface: AuthSurface };

export type AuthResultChannelMessage = {
  schemaVersion: 1;
  type: 'auth-result';
  requestId: string;
  message: AuthResultMessage;
};

export type PendingAuthRedirect = {
  surface: AuthSurface;
  returnTo: string;
};

export type AuthSessionBroadcast = {
  schemaVersion: 1;
  type: 'session-changed';
};

export function isAuthResultMessage(value: unknown): value is AuthResultMessage {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (
    candidate.type !== AUTH_POPUP_MESSAGE_TYPE
    || typeof candidate.ok !== 'boolean'
  ) return false;
  if (candidate.ok) {
    return isAuthSurface(candidate.surface)
      && candidate.error === undefined
      && (candidate.grant === undefined || typeof candidate.grant === 'string');
  }
  return (candidate.surface === undefined || isAuthSurface(candidate.surface))
    && candidate.grant === undefined
    && (candidate.error === 'cancelled' || candidate.error === 'failed');
}

export function isAuthResultChannelMessage(value: unknown): value is AuthResultChannelMessage {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.schemaVersion === 1
    && candidate.type === 'auth-result'
    && isAuthRequestId(candidate.requestId)
    && isAuthResultMessage(candidate.message);
}

export function resolveAuthResultMessage(
  value: unknown,
  expectedSurface?: AuthSurface,
): ResolvedAuthResultMessage | null {
  if (!isAuthResultMessage(value)) return null;
  if (value.surface && expectedSurface && value.surface !== expectedSurface) return null;
  const surface = value.surface ?? expectedSurface;
  return surface ? { ...value, surface } : null;
}

export function isPendingAuthRedirect(value: unknown): value is PendingAuthRedirect {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return isAuthSurface(candidate.surface) && typeof candidate.returnTo === 'string';
}

export function isAuthSessionResponse(value: unknown): value is AuthSessionResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.authenticated === false) {
    return Object.keys(candidate).length === 1;
  }
  if (candidate.authenticated !== true) return false;
  if (
    Object.keys(candidate).length !== 4
    || !Object.hasOwn(candidate, 'profile')
    || !Object.hasOwn(candidate, 'sessionKey')
    || !Object.hasOwn(candidate, 'expiresAt')
    || typeof candidate.profile !== 'object'
    || candidate.profile === null
  ) return false;
  const profile = candidate.profile as Record<string, unknown>;
  return Object.keys(profile).length === 3
    && Object.hasOwn(profile, 'username')
    && Object.hasOwn(profile, 'displayName')
    && Object.hasOwn(profile, 'avatarUrl')
    && isAuthSessionKey(candidate.sessionKey)
    && typeof candidate.expiresAt === 'string'
    && typeof profile.username === 'string'
    && typeof profile.displayName === 'string'
    && (profile.avatarUrl === null || profile.avatarUrl === '/api/auth/discord/avatar');
}

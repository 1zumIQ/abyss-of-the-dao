'use client';

import {
  createDiscordAuthStartPath,
  normalizeAuthReturnToLocation,
} from '@daoyuan/auth/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_SESSION_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY,
  LEGACY_AUTH_RESULT_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY,
  decodeAuthResultChannelMessage,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  decodePendingAuthRedirect,
  encodeAuthSessionBroadcast,
  encodeEmbedBootstrapRequest,
  encodePendingAuthRedirect,
  resolveAuthResultMessage,
  type PendingAuthRedirect,
  type ResolvedAuthResultMessage,
  type AuthSessionResponse,
  type AuthPromptState,
  type AuthStatus,
  type AuthSurface,
  type AuthWindowMode,
} from '@/modules/auth/contracts';
import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  decodeExternalAuthAttemptCreateResponse,
  decodeExternalAuthAttemptResultResponse,
  decodeExternalAuthHostCapability,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthOpenRequest,
  type ExternalAuthHostCapability,
} from '@daoyuan/auth/contracts';

export type AuthContextValue = {
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  dismissPrompt(): void;
  expireSession(): void;
  openSettings(): void;
  requireSession(): boolean | Promise<boolean>;
};

export type AuthNotice = {
  message: string;
  tone: 'info' | 'success' | 'error';
};

export type AuthSettingsDialogRenderProps = {
  open: boolean;
  onOpenChange(open: boolean): void;
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  error?: string;
  onLogin(): void;
  onLogout(): void;
};

export type AuthPromptDialogRenderProps = {
  state: AuthPromptState;
  onOpenChange(open: boolean): void;
  onLogin(): void;
};

export type AuthDialogsRenderProps = {
  isEmbed: boolean;
  settings?: AuthSettingsDialogRenderProps;
  prompt: AuthPromptDialogRenderProps;
};

export type AuthProviderProps = {
  children: ReactNode;
  isEmbed?: boolean;
  notify?(notice: AuthNotice): void;
  onPromptDismiss?(): void;
  onSessionChange?(session: Extract<AuthSessionResponse, { authenticated: true }> | undefined): void;
  Dialogs?: ComponentType<AuthDialogsRenderProps>;
};

type BaseAuthAttempt = {
  surface: AuthSurface;
  status: 'pending' | 'settled' | 'cancelled';
};

type PopupAuthAttempt = BaseAuthAttempt & {
  kind: 'popup';
  popup: Window | null;
  primarySessionProbe?: Promise<PrimarySessionAdoption>;
  storageAccess?: Promise<StorageAccessResult>;
  requestId: string;
};

type ExternalAuthAttempt = BaseAuthAttempt & {
  kind: 'external';
  abortController: AbortController;
  surface: 'embed';
};

type AuthAttempt = PopupAuthAttempt | ExternalAuthAttempt;

type ExternalAuthParentBridge = {
  bridgeId: string;
  parent: Window;
  targetOrigin: string;
};

class ExternalAuthFlowError extends Error {}
class ExternalAuthDeadlineError extends Error {}

type AuthResultCompletion = {
  embedSessionReady?: boolean;
};

type StorageAccessResult = {
  attempted: boolean;
  granted: boolean;
};

type PrimarySessionAdoption = {
  fallbackSynchronized: boolean;
  sessionReady: boolean;
};

const AUTH_POPUP_NAME = 'daoyuan-discord-oauth';
const AUTH_POPUP_FEATURES = 'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes';
const EMBED_AUTH_RESULT_POLL_TIMEOUT_MS = 5 * 60 * 1_000;
const EMBED_AUTH_RESULT_CLOSE_GRACE_MS = 8 * 1_000;
const EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS = 500;
const EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS = 2_000;
const EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS = 6 * 60 * 1_000;
const AUTH_RESULT_STORAGE_KEYS = [
  AUTH_SESSION_STORAGE_RESULT_KEY,
  LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY,
] as const;
const AUTH_PENDING_REDIRECT_STORAGE_KEYS = [
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY,
] as const;

async function fetchAuthSessionSnapshot(): Promise<AuthSessionResponse | undefined> {
  try {
    const response = await fetch('/api/auth/session', {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok) return undefined;
    return decodeAuthSessionResponse(value) ?? undefined;
  } catch {
    return undefined;
  }
}

const AuthContext = createContext<AuthContextValue>({
  status: 'unknown',
  dismissPrompt: () => undefined,
  expireSession: () => undefined,
  openSettings: () => undefined,
  // Isolated render helpers can omit the root provider. Their business
  // capability remains the write authority in that fallback.
  requireSession: () => true,
});

function currentReturnTo(): string {
  return normalizeAuthReturnToLocation(window.location) ?? '/';
}

function isMobileOrEmbeddedBrowser(): boolean {
  const userAgent = navigator.userAgent;
  const ipadDesktopMode = /Macintosh/iu.test(userAgent) && navigator.maxTouchPoints > 1;
  return ipadDesktopMode
    || /Android|iPhone|iPad|iPod|Mobile|; wv\)|WebView|FBAN|FBAV|Instagram|Line\//iu.test(userAgent)
    || (window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768);
}

function authStartUrl(
  surface: AuthSurface,
  mode: AuthWindowMode,
  returnTo: string,
  requestId?: string,
): string {
  return new URL(createDiscordAuthStartPath({
    surface,
    mode,
    returnTo,
    ...(requestId ? { requestId } : {}),
  }), window.location.origin).toString();
}

function createAuthRequestId(): string {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function openAuthPopup(url: string): Window | null {
  try {
    // Navigate in the user-activated window.open call. Opening about:blank first
    // can leave an empty tab in sandboxed host environments such as SillyTavern.
    return window.open(url, AUTH_POPUP_NAME, AUTH_POPUP_FEATURES);
  } catch {
    return null;
  }
}

function isAuthPopupClosed(popup: Window | null): boolean {
  if (!popup) return true;
  try {
    return popup.closed;
  } catch {
    return false;
  }
}

function abortableDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  const abortReason = (): Error => (
    signal.reason instanceof Error
      ? signal.reason
      : new DOMException('Auth attempt cancelled', 'AbortError')
  );
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason());
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortReason());
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function postExternalAuthOpenRequest(
  bridge: ExternalAuthParentBridge,
  href: string,
): boolean {
  if (window.parent !== bridge.parent) return false;
  try {
    bridge.parent.postMessage(encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId: bridge.bridgeId,
      href,
    }), bridge.targetOrigin);
    return true;
  } catch {
    return false;
  }
}

function isCurrentAuthAttempt(
  current: AuthAttempt | null,
  attempt: AuthAttempt,
): boolean {
  return current === attempt && attempt.status !== 'cancelled';
}

function isPendingAuthAttempt(
  current: AuthAttempt | null,
  attempt: AuthAttempt,
): boolean {
  return current === attempt && attempt.status === 'pending';
}

function authErrorMessage(
  result: Extract<ResolvedAuthResultMessage, { ok: false }>,
): string {
  return result.error === 'cancelled'
    ? '已取消 Discord 登录'
    : '没能连接 Discord，请再试一次';
}

function storePendingRedirect(pending: PendingAuthRedirect): void {
  try {
    window.sessionStorage.setItem(
      AUTH_PENDING_REDIRECT_STORAGE_KEY,
      JSON.stringify(encodePendingAuthRedirect(pending)),
    );
    window.sessionStorage.removeItem(LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY);
  } catch {
    // The validated server state still handles the normal redirect flow.
  }
}

function readPendingRedirect(): PendingAuthRedirect | undefined {
  for (const storageKey of AUTH_PENDING_REDIRECT_STORAGE_KEYS) {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) continue;
      const decoded = decodePendingAuthRedirect(JSON.parse(raw) as unknown);
      if (decoded) return decoded;
    } catch {
      // A corrupt current record must not hide a readable legacy record.
    }
  }
  return undefined;
}

export function AuthProvider({
  children,
  isEmbed = false,
  notify,
  onPromptDismiss,
  onSessionChange,
  Dialogs,
}: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('unknown');
  const [session, setSession] = useState<Extract<AuthSessionResponse, { authenticated: true }>>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<string>();
  const [prompt, setPrompt] = useState<AuthPromptState>({ open: false, reason: 'required' });
  const sessionRef = useRef<typeof session>(undefined);
  const loadPromiseRef = useRef<Promise<typeof session> | undefined>(undefined);
  const primarySessionAdoptionRef = useRef<Promise<PrimarySessionAdoption> | undefined>(undefined);
  const authAttemptRef = useRef<AuthAttempt | null>(null);
  const sessionRequestGenerationRef = useRef(0);
  const authChannelRef = useRef<BroadcastChannel | undefined>(undefined);
  const hasStorageAccessRef = useRef(false);
  const externalAuthBridgeRef = useRef<ExternalAuthParentBridge | null>(null);

  const ensureEmbedStorageAccess = useCallback(async (): Promise<StorageAccessResult> => {
    if (!isEmbed || hasStorageAccessRef.current) {
      return { attempted: false, granted: hasStorageAccessRef.current };
    }
    if (typeof document.requestStorageAccess !== 'function') {
      return { attempted: false, granted: false };
    }
    try {
      // This call must start while the iframe is processing the user's click.
      await document.requestStorageAccess();
      hasStorageAccessRef.current = true;
      return { attempted: true, granted: true };
    } catch {
      return { attempted: true, granted: false };
    }
  }, [isEmbed]);

  const applySession = useCallback((response: AuthSessionResponse) => {
    if (response.authenticated) {
      sessionRef.current = response;
      setSession(response);
      setStatus('authenticated');
      onSessionChange?.(response);
      return response;
    }
    sessionRef.current = undefined;
    setSession(undefined);
    setStatus('unauthenticated');
    onSessionChange?.(undefined);
    return undefined;
  }, [onSessionChange]);

  const loadSession = useCallback((force = false): Promise<typeof session> => {
    if (!force && sessionRef.current) return Promise.resolve(sessionRef.current);
    if (loadPromiseRef.current) return loadPromiseRef.current;
    const sessionRequestGeneration = sessionRequestGenerationRef.current;
    setStatus('loading');
    const request = fetchAuthSessionSnapshot().then((snapshot) => {
      if (sessionRequestGeneration !== sessionRequestGenerationRef.current) return sessionRef.current;
      if (!snapshot) {
        setStatus('error');
        return undefined;
      }
      return applySession(snapshot);
    }).finally(() => {
      if (loadPromiseRef.current === request) loadPromiseRef.current = undefined;
    });
    loadPromiseRef.current = request;
    return request;
  }, [applySession]);

  const invalidateSessionRequest = useCallback(() => {
    sessionRequestGenerationRef.current += 1;
    loadPromiseRef.current = undefined;
  }, []);

  const reloadSession = useCallback(() => {
    invalidateSessionRequest();
    return loadSession(true);
  }, [invalidateSessionRequest, loadSession]);

  const broadcastSessionChange = useCallback(() => {
    try {
      authChannelRef.current?.postMessage(encodeAuthSessionBroadcast());
    } catch {
      // Other tabs will lazily re-check if BroadcastChannel is unavailable.
    }
  }, []);

  const bootstrapEmbedSession = useCallback(async (grant: string): Promise<boolean> => {
    try {
      const response = await fetch('/api/auth/embed/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(encodeEmbedBootstrapRequest({ grant })),
      });
      return response.status === 204;
    } catch {
      return false;
    }
  }, []);

  const synchronizeEmbedFallbackSession = useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch('/api/auth/embed/fallback', {
        method: 'PUT',
        credentials: 'include',
      });
      return response.status === 204;
    } catch {
      return false;
    }
  }, []);

  const adoptPrimarySession = useCallback((): Promise<PrimarySessionAdoption> => {
    if (primarySessionAdoptionRef.current) return primarySessionAdoptionRef.current;

    const adoption = (async (): Promise<PrimarySessionAdoption> => {
      // While OAuth is still in progress, polling the read-only session route
      // avoids turning the expected absence of a primary cookie into repeated
      // fallback 401 responses. Discovery stays passive because this endpoint
      // can also resolve an embed fallback; the PUT remains the primary authority.
      const visibleSession = await fetchAuthSessionSnapshot();
      if (!visibleSession?.authenticated) {
        return { fallbackSynchronized: false, sessionReady: false };
      }

      const fallbackSynchronized = await synchronizeEmbedFallbackSession();
      // Commit only the post-synchronization snapshot. OAuth may replace the
      // primary cookie between discovery and PUT, and a rejected PUT may clear
      // a stale fallback; either case makes the discovery snapshot obsolete.
      const synchronizedSession = await reloadSession();
      return {
        fallbackSynchronized,
        sessionReady: fallbackSynchronized && Boolean(synchronizedSession),
      };
    })().finally(() => {
      if (primarySessionAdoptionRef.current === adoption) {
        primarySessionAdoptionRef.current = undefined;
      }
    });
    primarySessionAdoptionRef.current = adoption;
    return adoption;
  }, [reloadSession, synchronizeEmbedFallbackSession]);

  const ensurePrimarySessionAdopted = useCallback(async (
    attempt: PopupAuthAttempt,
  ): Promise<boolean> => {
    // The eager probe may have captured the primary cookie before OAuth replaced
    // it. Serialize behind that probe, then always synchronize the current
    // primary session so an older Set-Cookie response cannot win afterward.
    await attempt.primarySessionProbe;
    const adoption = await adoptPrimarySession();
    return adoption.fallbackSynchronized && adoption.sessionReady;
  }, [adoptPrimarySession]);

  const showPrompt = useCallback((reason: AuthPromptState['reason'], error?: string) => {
    setPrompt({ open: true, reason, error, notice: undefined });
  }, []);

  const cancelAuthAttempt = useCallback(() => {
    const attempt = authAttemptRef.current;
    if (!attempt) return;
    attempt.status = 'cancelled';
    authAttemptRef.current = null;
    try {
      if (attempt.kind === 'external') {
        attempt.abortController.abort(new DOMException('Auth attempt cancelled', 'AbortError'));
      } else {
        attempt.popup?.close();
      }
    } catch {
      // A cross-origin popup opened by this document can still reject access
      // while navigating. The pending request is invalidated regardless.
    }
  }, []);

  const dismissPrompt = useCallback(() => {
    cancelAuthAttempt();
    setPrompt((current) => ({
      ...current,
      error: undefined,
      notice: undefined,
      open: false,
    }));
  }, [cancelAuthAttempt]);

  const requireSession = useCallback(async (): Promise<boolean> => {
    if (sessionRef.current) return true;

    // V2 embed gestures arrive through postMessage and cannot transfer browser
    // user activation. Session discovery stays passive here; the existing
    // in-frame Discord button requests Storage Access during its real click.
    const resolved = await loadSession();
    if (resolved) return true;
    showPrompt('required');
    return false;
  }, [loadSession, showPrompt]);

  const finishAuthResult = useCallback(async (
    result: ResolvedAuthResultMessage,
    completion: AuthResultCompletion = {},
    attempt?: AuthAttempt,
  ) => {
    const isCurrentAttempt = () => (
      !attempt || isCurrentAuthAttempt(authAttemptRef.current, attempt)
    );
    if (!isCurrentAttempt()) return;
    try {
      if (!result.ok) {
        const message = authErrorMessage(result);
        if (result.surface === 'settings') {
          setSettingsOpen(false);
          setSettingsError(undefined);
          notify?.({ message, tone: result.error === 'cancelled' ? 'info' : 'error' });
        } else {
          showPrompt('required', message);
        }
        return;
      }
      const storageAccess = attempt?.kind === 'popup'
        ? await attempt.storageAccess
        : undefined;
      let embedSessionReady = completion.embedSessionReady ?? false;
      if (result.surface === 'embed' && storageAccess?.granted && !embedSessionReady) {
        if (
          !attempt
          || attempt.kind !== 'popup'
          || !await ensurePrimarySessionAdopted(attempt)
        ) {
          if (!isCurrentAttempt()) return;
          showPrompt('required', '主站会话切换失败，请重试');
          return;
        }
        embedSessionReady = true;
      }
      if (!isCurrentAttempt()) return;
      if (result.surface === 'embed' && !embedSessionReady) {
        if (storageAccess?.granted || !result.grant || !await bootstrapEmbedSession(result.grant)) {
          if (!isCurrentAttempt()) return;
          showPrompt(
            'required',
            storageAccess?.granted
              ? '已获得主站会话访问，但登录状态暂时不可用，请重试'
              : 'Discord 已连接，但嵌入会话建立失败，请重试',
          );
          return;
        }
      }
      if (!isCurrentAttempt()) return;
      const resolved = embedSessionReady
        ? sessionRef.current ?? await reloadSession()
        : await reloadSession();
      if (!isCurrentAttempt()) return;
      if (!resolved) {
        const message = 'Discord 已连接，但 WIKI 暂时没能完成登录，请再试一次';
        if (result.surface === 'settings') setSettingsError(message);
        else showPrompt('required', message);
        return;
      }
      broadcastSessionChange();
      setSettingsError(undefined);
      if (result.surface === 'settings') {
        setSettingsOpen(true);
      } else {
        setPrompt((current) => ({ ...current, open: false, error: undefined }));
        notify?.({ message: 'Discord 已连接', tone: 'success' });
      }
    } finally {
      if (attempt && authAttemptRef.current === attempt) authAttemptRef.current = null;
    }
  }, [
    bootstrapEmbedSession,
    broadcastSessionChange,
    ensurePrimarySessionAdopted,
    reloadSession,
    showPrompt,
    notify,
  ]);

  const settleAuthAttempt = useCallback((
    attempt: AuthAttempt,
    result: ResolvedAuthResultMessage,
    completion?: AuthResultCompletion,
  ): boolean => {
    if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return false;
    attempt.status = 'settled';
    void finishAuthResult(result, completion, attempt);
    return true;
  }, [finishAuthResult]);

  const waitForEmbedSession = useCallback(async (attempt: PopupAuthAttempt) => {
    const deadline = Date.now() + EMBED_AUTH_RESULT_POLL_TIMEOUT_MS;
    let popupClosedAt: number | undefined;
    let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
    while (Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, delayMs);
      });
      if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return;
      if (!isAuthPopupClosed(attempt.popup)) continue;
      popupClosedAt ??= Date.now();

      const storageAccess = await attempt.storageAccess;
      let resolved: boolean;
      if (storageAccess?.granted) {
        resolved = await ensurePrimarySessionAdopted(attempt);
      } else {
        resolved = Boolean(await loadSession(true));
      }
      if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return;
      if (resolved) {
        settleAuthAttempt(attempt, {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'embed',
        }, { embedSessionReady: true });
        return;
      }
      if (Date.now() - popupClosedAt >= EMBED_AUTH_RESULT_CLOSE_GRACE_MS) {
        settleAuthAttempt(attempt, {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: false,
          surface: 'embed',
          error: 'cancelled',
        });
        return;
      }
      delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
    }

    if (isPendingAuthAttempt(authAttemptRef.current, attempt)) {
      setPrompt((current) => ({
        ...current,
        error: '登录结果等待超时，请重新点击登录',
        notice: undefined,
      }));
    }
  }, [ensurePrimarySessionAdopted, loadSession, settleAuthAttempt]);

  const startExternalEmbedLogin = useCallback(async (
    bridge: ExternalAuthParentBridge,
    returnTo: string,
  ) => {
    const attempt: ExternalAuthAttempt = {
      kind: 'external',
      abortController: new AbortController(),
      surface: 'embed',
      status: 'pending',
    };
    authAttemptRef.current = attempt;
    const fail = (message: string) => {
      if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return;
      attempt.status = 'settled';
      authAttemptRef.current = null;
      setPrompt((current) => ({ ...current, error: message, notice: undefined }));
    };
    let deadlineTimer: number | undefined;

    try {
      const createResponse = await fetch('/api/auth/embed/external/attempt', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(encodeExternalAuthAttemptCreateRequest({ returnTo })),
        signal: attempt.abortController.signal,
      });
      const createValue: unknown = await createResponse.json().catch(() => null);
      const created = decodeExternalAuthAttemptCreateResponse(createValue);
      if (!createResponse.ok || !created) {
        throw new ExternalAuthFlowError('登录服务暂时不可用，请稍后重试');
      }
      if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return;

      const now = Date.now();
      const deadline = Date.parse(created.expiresAt);
      if (
        !Number.isFinite(deadline)
        || deadline <= now
        || deadline > now + EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS
      ) throw new ExternalAuthFlowError('登录接力已失效，请重新点击登录');
      deadlineTimer = window.setTimeout(() => {
        attempt.abortController.abort(new ExternalAuthDeadlineError('External Auth expired'));
      }, deadline - now);
      if (!postExternalAuthOpenRequest(bridge, created.startUrl)) {
        throw new ExternalAuthFlowError('无法请求 TauriTavern 打开系统浏览器，请重试');
      }
      setPrompt((current) => ({
        ...current,
        error: undefined,
        notice: '已在系统浏览器打开 Discord。完成后返回 TauriTavern，本页面会自动继续。',
      }));

      let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
      while (Date.now() < deadline) {
        await abortableDelay(delayMs, attempt.abortController.signal);
        if (!isPendingAuthAttempt(authAttemptRef.current, attempt)) return;
        const response = await fetch('/api/auth/embed/external/attempt/result', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(encodeExternalAuthAttemptResultRequest({
            attemptId: created.attemptId,
            pollSecret: created.pollSecret,
          })),
          signal: attempt.abortController.signal,
        });
        const value: unknown = await response.json().catch(() => null);
        const result = decodeExternalAuthAttemptResultResponse(value);
        if (!response.ok || !result) {
          throw new ExternalAuthFlowError(
            response.status === 401
              ? '登录接力已失效，请重新点击登录'
              : '登录服务暂时不可用，请稍后重试',
          );
        }
        if (result.status === 'pending') {
          delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
          continue;
        }
        if (result.status === 'succeeded') {
          settleAuthAttempt(attempt, {
            type: AUTH_POPUP_MESSAGE_TYPE,
            ok: true,
            surface: 'embed',
          }, { embedSessionReady: true });
          return;
        }
        settleAuthAttempt(attempt, {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: false,
          surface: 'embed',
          error: result.status === 'cancelled' ? 'cancelled' : 'failed',
        });
        return;
      }
      fail('登录结果等待超时，请重新点击登录');
    } catch (error) {
      if (attempt.abortController.signal.reason instanceof ExternalAuthDeadlineError) {
        fail('登录结果等待超时，请重新点击登录');
        return;
      }
      if (isAbortError(error) || attempt.abortController.signal.aborted) return;
      fail(error instanceof ExternalAuthFlowError
        ? error.message
        : '登录服务暂时不可用，请稍后重试');
    } finally {
      if (deadlineTimer !== undefined) window.clearTimeout(deadlineTimer);
    }
  }, [settleAuthAttempt]);

  const startDiscordLogin = useCallback((surface: AuthSurface) => {
    cancelAuthAttempt();
    setSettingsError(undefined);
    setPrompt((current) => ({ ...current, error: undefined, notice: undefined }));
    const returnTo = currentReturnTo();
    const mustUsePopup = surface === 'embed';
    const externalBridge = mustUsePopup ? externalAuthBridgeRef.current : null;
    if (externalBridge) {
      void startExternalEmbedLogin(externalBridge, returnTo);
      return;
    }
    const useRedirect = !mustUsePopup && isMobileOrEmbeddedBrowser();
    if (useRedirect) {
      storePendingRedirect({ surface, returnTo });
      window.location.assign(authStartUrl(surface, 'redirect', returnTo));
      return;
    }
    const requestId = createAuthRequestId();
    const storageAccess = mustUsePopup ? ensureEmbedStorageAccess() : undefined;
    const popup = openAuthPopup(authStartUrl(surface, 'popup', returnTo, requestId));
    if (!popup && !mustUsePopup) {
      storePendingRedirect({ surface, returnTo });
      window.location.assign(authStartUrl(surface, 'redirect', returnTo));
      return;
    }
    const attempt: PopupAuthAttempt = {
      kind: 'popup',
      popup,
      surface,
      ...(storageAccess ? { storageAccess } : {}),
      requestId,
      status: 'pending',
    };
    const primarySessionProbe = storageAccess?.then((result) => (
      result.granted
        ? adoptPrimarySession()
        : { fallbackSynchronized: false, sessionReady: false }
    ));
    if (primarySessionProbe) attempt.primarySessionProbe = primarySessionProbe;
    authAttemptRef.current = attempt;
    if (mustUsePopup) {
      void waitForEmbedSession(attempt);
      void primarySessionProbe?.then((ready) => {
        if (!ready.sessionReady || !isPendingAuthAttempt(authAttemptRef.current, attempt)) return;
        settleAuthAttempt(attempt, {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'embed',
        }, { embedSessionReady: true });
        try {
          attempt.popup?.close();
        } catch {
          // The primary session is already available to this iframe.
        }
      });
      void (storageAccess ?? Promise.resolve({ attempted: false, granted: false }))
        .then((storageAccess) => {
          if (
            !storageAccess.granted
            && storageAccess.attempted
            && isPendingAuthAttempt(authAttemptRef.current, attempt)
          ) {
            setPrompt((current) => ({
              ...current,
              notice: 'Safari 未授予嵌入存储访问，登录后请允许访问 DaoYuan 的登录状态。',
            }));
          }
        });
    }
    if (!popup) {
      setPrompt((current) => ({
        ...current,
        notice: '正在等待授权结果，请完成 Discord 登录。若未看到授权页，请允许弹窗后再次点击登录。',
      }));
      return;
    }
    try {
      popup.focus();
    } catch {
      // The popup is already navigating; focus is only a best-effort hint.
    }
  }, [
    adoptPrimarySession,
    cancelAuthAttempt,
    ensureEmbedStorageAccess,
    settleAuthAttempt,
    startExternalEmbedLogin,
    waitForEmbedSession,
  ]);

  useEffect(() => () => cancelAuthAttempt(), [cancelAuthAttempt]);

  const openSettings = useCallback(() => {
    if (isEmbed) return;
    setSettingsOpen(true);
    setSettingsError(undefined);
    void loadSession();
  }, [isEmbed, loadSession]);

  const logout = useCallback(async () => {
    setSettingsError(undefined);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      if (response.status !== 204) throw new Error('Logout failed');
      invalidateSessionRequest();
      applySession({ authenticated: false });
      broadcastSessionChange();
    } catch {
      setSettingsError('退出失败，请稍后重试');
    }
  }, [applySession, broadcastSessionChange, invalidateSessionRequest]);

  useEffect(() => {
    if (!isEmbed || window.parent === window) return undefined;
    const parent = window.parent;
    let activeBridge: ExternalAuthParentBridge | null = null;
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== parent) return;
      const capability: ExternalAuthHostCapability | null = decodeExternalAuthHostCapability(
        event.data,
      );
      if (!capability || event.origin.length === 0) return;
      const bridge: ExternalAuthParentBridge = {
        bridgeId: capability.bridgeId,
        parent,
        targetOrigin: event.origin === 'null' ? '*' : event.origin,
      };
      activeBridge = bridge;
      externalAuthBridgeRef.current = bridge;
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (externalAuthBridgeRef.current === activeBridge) {
        externalAuthBridgeRef.current = null;
      }
    };
  }, [isEmbed]);

  useEffect(() => {
    if (!isEmbed || typeof document.hasStorageAccess !== 'function') return undefined;
    let active = true;
    void document.hasStorageAccess().then((allowed) => {
      if (!active) return;
      hasStorageAccessRef.current = allowed;
      if (allowed) void adoptPrimarySession();
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [adoptPrimarySession, isEmbed]);

  useEffect(() => {
    if (!isEmbed) return undefined;
    let pending = false;
    const revalidateVisibleSession = () => {
      if (document.visibilityState === 'hidden' || !sessionRef.current || pending) return;
      pending = true;
      void reloadSession().finally(() => {
        pending = false;
      });
    };
    window.addEventListener('focus', revalidateVisibleSession);
    document.addEventListener('visibilitychange', revalidateVisibleSession);
    return () => {
      window.removeEventListener('focus', revalidateVisibleSession);
      document.removeEventListener('visibilitychange', revalidateVisibleSession);
    };
  }, [isEmbed, reloadSession]);

  useEffect(() => {
    let restoreTimer: number | undefined;
    const onMessage = (event: MessageEvent) => {
      const attempt = authAttemptRef.current;
      if (
        event.origin !== window.location.origin
        || !attempt
        || attempt.kind !== 'popup'
        || !isPendingAuthAttempt(authAttemptRef.current, attempt)
        || !attempt.popup
        || event.source !== attempt.popup
      ) return;
      const result = resolveAuthResultMessage(event.data, attempt.surface);
      if (!result) return;
      settleAuthAttempt(attempt, result);
    };
    window.addEventListener('message', onMessage);

    try {
      const pending = readPendingRedirect();
      const storedResults = AUTH_RESULT_STORAGE_KEYS.flatMap((storageKey) => {
        const raw = window.sessionStorage.getItem(storageKey);
        if (!raw) return [];
        try {
          const value: unknown = JSON.parse(raw);
          const result = resolveAuthResultMessage(value, pending?.surface);
          return result ? [result] : [];
        } catch {
          return [];
        }
      });
      if (storedResults.length > 0) {
        for (const storageKey of AUTH_RESULT_STORAGE_KEYS) {
          window.sessionStorage.removeItem(storageKey);
        }
        for (const storageKey of AUTH_PENDING_REDIRECT_STORAGE_KEYS) {
          window.sessionStorage.removeItem(storageKey);
        }
        const [result] = storedResults;
        if (result) restoreTimer = window.setTimeout(() => void finishAuthResult(result), 0);
      }
    } catch {
      // Current-tab OAuth still leaves the HttpOnly session available to a later check.
    }
    return () => {
      window.removeEventListener('message', onMessage);
      if (restoreTimer !== undefined) window.clearTimeout(restoreTimer);
    };
  }, [finishAuthResult, settleAuthAttempt]);

  useEffect(() => {
    const onChannelMessage = (event: MessageEvent) => {
      const attempt = authAttemptRef.current;
      const value = decodeAuthResultChannelMessage(event.data);
      if (
        !attempt
        || attempt.kind !== 'popup'
        || !isPendingAuthAttempt(authAttemptRef.current, attempt)
        || !value
      ) return;
      if (value.requestId !== attempt.requestId) return;
      const result = resolveAuthResultMessage(value.message, attempt.surface);
      if (!result) return;
      settleAuthAttempt(attempt, result);
    };

    const channels: BroadcastChannel[] = [];
    for (const channelName of [AUTH_RESULT_CHANNEL_NAME, LEGACY_AUTH_RESULT_CHANNEL_NAME]) {
      try {
        const channel = new BroadcastChannel(channelName);
        channel.addEventListener('message', onChannelMessage);
        channels.push(channel);
      } catch {
        // The other transport can still deliver the callback result.
      }
    }
    if (channels.length === 0) return undefined;
    return () => {
      for (const channel of channels) {
        channel.removeEventListener('message', onChannelMessage);
        channel.close();
      }
    };
  }, [settleAuthAttempt]);

  useEffect(() => {
    const onChannelMessage = (event: MessageEvent) => {
      if (!decodeAuthSessionBroadcast(event.data)) return;
      void reloadSession();
    };
    const channels: BroadcastChannel[] = [];
    for (const channelName of [AUTH_SESSION_CHANNEL_NAME, LEGACY_AUTH_SESSION_CHANNEL_NAME]) {
      try {
        const channel = new BroadcastChannel(channelName);
        channel.addEventListener('message', onChannelMessage);
        channels.push(channel);
        if (channelName === AUTH_SESSION_CHANNEL_NAME) authChannelRef.current = channel;
      } catch {
        // Cross-tab refresh remains best-effort when BroadcastChannel is unavailable.
      }
    }
    if (channels.length === 0) return undefined;
    return () => {
      const currentChannel = authChannelRef.current;
      if (currentChannel && channels.includes(currentChannel)) {
        authChannelRef.current = undefined;
      }
      for (const channel of channels) {
        channel.removeEventListener('message', onChannelMessage);
        channel.close();
      }
    };
  }, [reloadSession]);

  const expireSession = useCallback(() => {
    invalidateSessionRequest();
    applySession({ authenticated: false });
    showPrompt('expired');
  }, [applySession, invalidateSessionRequest, showPrompt]);

  const context = useMemo<AuthContextValue>(() => ({
    status,
    session,
    dismissPrompt,
    expireSession,
    openSettings,
    requireSession,
  }), [dismissPrompt, expireSession, openSettings, requireSession, session, status]);

  return (
    <AuthContext.Provider value={context}>
      {children}
      {Dialogs ? (
        <Dialogs
          isEmbed={isEmbed}
          {...(!isEmbed ? {
            settings: {
              open: settingsOpen,
              onOpenChange: setSettingsOpen,
              status,
              session,
              error: settingsError,
              onLogin: () => startDiscordLogin('settings'),
              onLogout: () => {
                void logout();
              },
            },
          } : {})}
          prompt={{
            state: prompt,
            onOpenChange: (open) => {
              if (open) setPrompt((current) => ({ ...current, open: true }));
              else {
                dismissPrompt();
                if (isEmbed) onPromptDismiss?.();
              }
            },
            onLogin: () => startDiscordLogin(isEmbed ? 'embed' : 'prompt'),
          }}
        />
      ) : null}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  CircleCheck,
  ExternalLink,
  LoaderCircle,
  LogIn,
  LogOut,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  AUTH_SESSION_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  isAuthResultMessage,
  isAuthSessionResponse,
  type AuthResultMessage,
  type AuthSessionResponse,
  type AuthSurface,
} from '../auth/contracts';
import {
  APPLAUSE_AUTH_REQUIRED_EVENT,
  type ApplauseAuthRequiredDetail,
} from '../applause/auth-events';
import { ApplauseCoreBoundary } from './ApplauseCoreBoundary';
import { useApplauseQuota, useApplauseStore } from './ApplauseProvider';
import { useToast } from './ToastProvider';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from './ui/dialog';

type AuthStatus = 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';

type AuthContextValue = {
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  openSettings(): void;
  requireApplauseSession(): boolean | Promise<boolean>;
};

type PromptState = {
  open: boolean;
  reason: 'required' | 'expired';
  error?: string;
};

const AuthContext = createContext<AuthContextValue>({
  status: 'unknown',
  openSettings: () => undefined,
  // Isolated render helpers can omit the root provider; the applause store and
  // server remain the write authority in that fallback.
  requireApplauseSession: () => true,
});

function currentReturnTo(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function isMobileOrEmbeddedBrowser(): boolean {
  const userAgent = navigator.userAgent;
  const ipadDesktopMode = /Macintosh/iu.test(userAgent) && navigator.maxTouchPoints > 1;
  return ipadDesktopMode
    || /Android|iPhone|iPad|iPod|Mobile|; wv\)|WebView|FBAN|FBAV|Instagram|Line\//iu.test(userAgent)
    || (window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768);
}

function authStartUrl(surface: AuthSurface, mode: 'popup' | 'redirect'): string {
  const params = new URLSearchParams({ surface, mode, returnTo: currentReturnTo() });
  return new URL(`/api/auth/discord/start?${params.toString()}`, window.location.origin).toString();
}

function authErrorMessage(result: AuthResultMessage): string {
  return result.error === 'cancelled'
    ? '已取消 Discord 登录'
    : '没能连接 Discord，请再试一次';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isEmbed = pathname.startsWith('/embed/');
  const applauseStore = useApplauseStore();
  const [status, setStatus] = useState<AuthStatus>('unknown');
  const [session, setSession] = useState<Extract<AuthSessionResponse, { authenticated: true }>>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<string>();
  const [prompt, setPrompt] = useState<PromptState>({ open: false, reason: 'required' });
  const { showToast } = useToast();
  const sessionRef = useRef<typeof session>(undefined);
  const loadPromiseRef = useRef<Promise<typeof session> | undefined>(undefined);
  const expectedPopupRef = useRef<Window | null>(null);
  const requestGenerationRef = useRef(0);
  const authChannelRef = useRef<BroadcastChannel | undefined>(undefined);
  const hasStorageAccessRef = useRef(false);

  const applySession = useCallback((response: AuthSessionResponse) => {
    if (response.authenticated) {
      sessionRef.current = response;
      setSession(response);
      setStatus('authenticated');
      applauseStore.bindAuthSession(response.sessionKey);
      return response;
    }
    sessionRef.current = undefined;
    setSession(undefined);
    setStatus('unauthenticated');
    applauseStore.bindAuthSession(undefined);
    return undefined;
  }, [applauseStore]);

  const loadSession = useCallback((force = false): Promise<typeof session> => {
    if (!force && sessionRef.current) return Promise.resolve(sessionRef.current);
    if (loadPromiseRef.current) return loadPromiseRef.current;
    const generation = requestGenerationRef.current;
    setStatus('loading');
    const request = fetch('/api/auth/session', {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    }).then(async (response) => {
      const value: unknown = await response.json().catch(() => null);
      if (generation !== requestGenerationRef.current) return sessionRef.current;
      if (!response.ok || !isAuthSessionResponse(value)) {
        setStatus('error');
        return undefined;
      }
      return applySession(value);
    }).catch(() => {
      if (generation === requestGenerationRef.current) setStatus('error');
      return undefined;
    }).finally(() => {
      if (loadPromiseRef.current === request) loadPromiseRef.current = undefined;
    });
    loadPromiseRef.current = request;
    return request;
  }, [applySession]);

  const broadcastSessionChange = useCallback(() => {
    try {
      authChannelRef.current?.postMessage({ schemaVersion: 1, type: 'session-changed' });
    } catch {
      // Other tabs will lazily re-check if BroadcastChannel is unavailable.
    }
  }, []);

  const bootstrapEmbedSession = useCallback(async (grant?: string): Promise<boolean> => {
    try {
      const response = await fetch('/api/auth/embed/bootstrap', {
        method: 'POST',
        credentials: 'include',
        ...(grant ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grant }),
        } : {}),
      });
      return response.status === 204;
    } catch {
      return false;
    }
  }, []);

  const showPrompt = useCallback((reason: PromptState['reason'], error?: string) => {
    setPrompt({ open: true, reason, error });
  }, []);

  const requireApplauseSession = useCallback(async (): Promise<boolean> => {
    if (sessionRef.current) return true;

    let requestedStorageAccess = false;
    if (
      isEmbed
      && !hasStorageAccessRef.current
      && typeof document.requestStorageAccess === 'function'
    ) {
      requestedStorageAccess = true;
      try {
        // This call intentionally happens before the first await so it retains
        // the applause click's transient user activation.
        await document.requestStorageAccess();
        hasStorageAccessRef.current = true;
      } catch {
        // A partitioned embed cookie may still authenticate the request.
      }
    }

    const resolved = await loadSession(requestedStorageAccess);
    if (resolved) {
      if (isEmbed && requestedStorageAccess) void bootstrapEmbedSession();
      return true;
    }
    showPrompt('required');
    return false;
  }, [bootstrapEmbedSession, isEmbed, loadSession, showPrompt]);

  const finishAuthResult = useCallback(async (result: AuthResultMessage) => {
    if (!result.ok) {
      const message = authErrorMessage(result);
      if (result.surface === 'settings') {
        setSettingsError(undefined);
        if (result.error === 'cancelled') {
          setSettingsOpen(false);
          showToast({ message, tone: 'info' });
        } else {
          setSettingsOpen(true);
          setSettingsError(message);
        }
      } else {
        showPrompt('required', message);
      }
      return;
    }
    if (result.surface === 'embed') {
      if (!result.grant || !await bootstrapEmbedSession(result.grant)) {
        showPrompt('required', 'Discord 已连接，但嵌入会话建立失败，请重试');
        return;
      }
    }
    requestGenerationRef.current += 1;
    loadPromiseRef.current = undefined;
    const resolved = await loadSession(true);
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
      showToast({ message: 'Discord 已连接', tone: 'success' });
    }
  }, [bootstrapEmbedSession, broadcastSessionChange, loadSession, showPrompt, showToast]);

  const startDiscordLogin = useCallback((surface: AuthSurface) => {
    setSettingsError(undefined);
    setPrompt((current) => ({ ...current, error: undefined }));
    const mustUsePopup = surface === 'embed';
    const useRedirect = !mustUsePopup && isMobileOrEmbeddedBrowser();
    if (useRedirect) {
      window.location.assign(authStartUrl(surface, 'redirect'));
      return;
    }
    const popup = window.open(
      'about:blank',
      'daoyuan-discord-oauth',
      'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes',
    );
    if (!popup) {
      if (mustUsePopup) {
        showPrompt('required', '无法打开授权窗口，请允许弹窗后再次点击登录');
      } else {
        window.location.assign(authStartUrl(surface, 'redirect'));
      }
      return;
    }
    expectedPopupRef.current = popup;
    popup.location.replace(authStartUrl(surface, 'popup'));
    popup.focus();
  }, [showPrompt]);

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
      requestGenerationRef.current += 1;
      loadPromiseRef.current = undefined;
      applySession({ authenticated: false });
      broadcastSessionChange();
    } catch {
      setSettingsError('退出失败，请稍后重试');
    }
  }, [applySession, broadcastSessionChange]);

  useEffect(() => {
    if (!isEmbed || typeof document.hasStorageAccess !== 'function') return undefined;
    let active = true;
    void document.hasStorageAccess().then((allowed) => {
      if (active) hasStorageAccessRef.current = allowed;
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isEmbed]);

  useEffect(() => {
    let restoreTimer: number | undefined;
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin
        || event.source !== expectedPopupRef.current
        || !isAuthResultMessage(event.data)
      ) return;
      expectedPopupRef.current = null;
      void finishAuthResult(event.data);
    };
    window.addEventListener('message', onMessage);

    try {
      const raw = window.sessionStorage.getItem(AUTH_SESSION_STORAGE_RESULT_KEY);
      if (raw) {
        window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_RESULT_KEY);
        const value: unknown = JSON.parse(raw);
        if (isAuthResultMessage(value)) {
          restoreTimer = window.setTimeout(() => void finishAuthResult(value), 0);
        }
      }
    } catch {
      // Current-tab OAuth still leaves the HttpOnly session available to a later check.
    }
    return () => {
      window.removeEventListener('message', onMessage);
      if (restoreTimer !== undefined) window.clearTimeout(restoreTimer);
    };
  }, [finishAuthResult]);

  useEffect(() => {
    const onAuthRequired = (event: Event) => {
      const detail = (event as CustomEvent<ApplauseAuthRequiredDetail>).detail;
      if (detail?.reason !== 'expired') return;
      sessionRef.current = undefined;
      setSession(undefined);
      setStatus('unauthenticated');
      showPrompt('expired');
    };
    document.addEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
    return () => document.removeEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
  }, [showPrompt]);

  useEffect(() => {
    try {
      const channel = new BroadcastChannel(AUTH_SESSION_CHANNEL_NAME);
      authChannelRef.current = channel;
      channel.addEventListener('message', (event) => {
        const value = event.data as { schemaVersion?: unknown; type?: unknown };
        if (value?.schemaVersion !== 1 || value.type !== 'session-changed') return;
        requestGenerationRef.current += 1;
        loadPromiseRef.current = undefined;
        void loadSession(true);
      });
      return () => {
        authChannelRef.current = undefined;
        channel.close();
      };
    } catch {
      return undefined;
    }
  }, [loadSession]);

  const authenticatedSessionKey = session?.sessionKey;

  useEffect(() => {
    applauseStore.bindAuthSession(authenticatedSessionKey);
    if (!settingsOpen || status !== 'authenticated' || !authenticatedSessionKey) return;
    void applauseStore.ensureQuota();
  }, [applauseStore, authenticatedSessionKey, settingsOpen, status]);

  const context = useMemo<AuthContextValue>(() => ({
    status,
    session,
    openSettings,
    requireApplauseSession,
  }), [openSettings, requireApplauseSession, session, status]);

  return (
    <AuthContext.Provider value={context}>
      {children}
      {!isEmbed ? (
        <ApplauseCoreBoundary enabled={settingsOpen}>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            status={status}
            session={session}
            error={settingsError}
            onLogin={() => startDiscordLogin('settings')}
            onLogout={logout}
          />
        </ApplauseCoreBoundary>
      ) : null}
      <AuthPromptDialog
        state={prompt}
        onOpenChange={(open) => setPrompt((current) => ({ ...current, open }))}
        onLogin={() => startDiscordLogin(isEmbed ? 'embed' : 'prompt')}
      />
    </AuthContext.Provider>
  );
}

function DiscordDisclosure() {
  return (
    <div className="c-auth-disclosure">
      <ShieldCheck aria-hidden="true" />
      <p>
        道渊 WIKI 只使用 Discord 的基础资料确认你的账户。
      </p>
    </div>
  );
}

function DiscordLoginButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="c-auth-button c-auth-button--discord" onClick={onClick}>
      <LogIn aria-hidden="true" />
      使用 Discord 登录
      <ExternalLink aria-hidden="true" />
    </button>
  );
}

function DiscordAvatar({
  src,
  displayName,
  username,
}: {
  src: string | null;
  displayName: string;
  username: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const fallbackLabel = Array.from(displayName.trim() || username.trim() || 'D')[0] ?? 'D';

  return (
    <span className="c-settings-account__avatar-frame">
      {src && !imageFailed ? (
        // The private avatar proxy requires the browser's HttpOnly session.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={`${displayName} 的 Discord 头像`}
          className="c-settings-account__avatar-image"
          decoding="async"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="c-settings-account__avatar-fallback" aria-hidden="true">
          {fallbackLabel}
        </span>
      )}
    </span>
  );
}

function SettingsDialog({
  open,
  onOpenChange,
  status,
  session,
  error,
  onLogin,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  error?: string;
  onLogin: () => void;
  onLogout: () => void;
}) {
  const quota = useApplauseQuota();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="c-auth-dialog__content--settings"
      >
        <div className="c-settings-dialog__header">
          <DialogTitle>设置</DialogTitle>
        </div>
        <div className="c-settings-dialog__layout">
          <nav className="c-settings-dialog__navigation" aria-label="设置分区">
            <button type="button" className="c-settings-dialog__navigation-item is-active" aria-current="page">
              <UserRound aria-hidden="true" />
              账户
            </button>
          </nav>
          <section className="c-settings-dialog__section" aria-labelledby="settings-account-title">
            <div className="c-settings-dialog__section-heading">
              <div className="c-settings-dialog__section-title">
                <p className="c-settings-dialog__eyebrow">Discord</p>
                <div className="c-settings-dialog__section-title-row">
                  <h2 id="settings-account-title">Discord 账户</h2>
                  {session ? (
                    <span className="c-settings-account__status">
                      <CircleCheck aria-hidden="true" />
                      已连接
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            {status === 'loading' || status === 'unknown' ? (
              <div className="c-auth-loading" role="status">
                <LoaderCircle aria-hidden="true" />
                正在加载账户信息
              </div>
            ) : session ? (
              <div className="c-settings-account">
                <div className="c-settings-account__identity">
                  <DiscordAvatar
                    key={session.sessionKey}
                    src={session.profile.avatarUrl}
                    displayName={session.profile.displayName}
                    username={session.profile.username}
                  />
                  <div>
                    <strong>{session.profile.displayName}</strong>
                    <span>@{session.profile.username}</span>
                  </div>
                </div>
                <div className="c-settings-account__quota">
                  <div>
                    <span>赞数</span>
                    <strong>{quota.state === 'unknown' ? '…' : quota.remaining}</strong>
                  </div>
                  <p>每天 0 点（北京时间）刷新</p>
                </div>
                <DiscordDisclosure />
                <button type="button" className="c-auth-button c-auth-button--secondary" onClick={onLogout}>
                  <LogOut aria-hidden="true" />
                  退出登录
                </button>
              </div>
            ) : (
              <div className="c-settings-account c-settings-account--disconnected">
                <p>登录 Discord 后即可点赞。每日点赞额度会与账户绑定，每天自动刷新。</p>
                <DiscordDisclosure />
                <DiscordLoginButton onClick={onLogin} />
              </div>
            )}
            {error ? <p className="c-auth-error" role="alert">{error}</p> : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AuthPromptDialog({
  state,
  onOpenChange,
  onLogin,
}: {
  state: PromptState;
  onOpenChange: (open: boolean) => void;
  onLogin: () => void;
}) {
  const title = state.reason === 'expired' ? '登录已过期' : '登录后点赞';
  return (
    <Dialog open={state.open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="c-auth-dialog__content--prompt"
      >
        <div className="c-auth-prompt__icon" aria-hidden="true"><UserRound /></div>
        <DialogTitle>{title}</DialogTitle>
        <DiscordDisclosure />
        {state.error ? <p className="c-auth-error" role="alert">{state.error}</p> : null}
        <DiscordLoginButton onClick={onLogin} />
      </DialogContent>
    </Dialog>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

'use client';

import {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserConsumerAuthorization,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import type {
  AuthPromptState,
  AuthSessionResponse,
  AuthStatus,
  ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';

export type AuthContextValue = {
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  consumerAuthorizations: readonly BrowserConsumerAuthorization[];
  dismissPrompt(): void;
  expireSession(consumerPolicyId?: ConsumerPolicyId): void;
  fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ): Promise<Response>;
  logout(): Promise<boolean>;
  openSettings(): void;
  requireConsumer(consumerPolicyId: ConsumerPolicyId): boolean | Promise<boolean>;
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
  loginReady: boolean;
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
  Dialogs?: ComponentType<AuthDialogsRenderProps>;
};

const AuthContext = createContext<AuthContextValue>({
  status: 'unknown',
  consumerAuthorizations: [],
  dismissPrompt: () => undefined,
  expireSession: () => undefined,
  fetchConsumer: (_consumerPolicyId, input, init) => globalThis.fetch(input, init),
  logout: async () => false,
  openSettings: () => undefined,
  // Isolated render helpers can omit the root provider. Their business
  // capability remains the write authority in that fallback.
  requireSession: () => true,
  requireConsumer: () => true,
});

export function AuthProvider({
  children,
  isEmbed = false,
  notify,
  onPromptDismiss,
  Dialogs,
}: AuthProviderProps) {
  const [facade] = useState<BrowserAuthFacade>(() => createBrowserAuthFacade({
    surface: isEmbed ? 'wiki-iframe' : 'wiki-top-level',
  }));

  const subscribe = useCallback(
    (listener: () => void) => facade.subscribe(listener),
    [facade],
  );
  const getSnapshot = useCallback(() => facade.getSnapshot(), [facade]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const { session, status } = snapshot;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<string>();
  const [prompt, setPrompt] = useState<AuthPromptState>({
    open: false,
    reason: 'required',
  });
  const [promptLoginReady, setPromptLoginReady] = useState(false);
  const promptConsumerPolicyId = useRef<ConsumerPolicyId | undefined>(undefined);

  const showPrompt = useCallback((
    reason: AuthPromptState['reason'],
    error?: string,
    loginReady = true,
  ) => {
    setPromptLoginReady(loginReady);
    setPrompt({
      open: true,
      reason,
      ...(error ? { error } : {}),
    });
  }, []);

  const prepareConsumerPrompt = useCallback(async (
    consumerPolicyId: ConsumerPolicyId,
    reason: AuthPromptState['reason'],
    priorError?: string,
  ): Promise<boolean> => {
    setPromptLoginReady(false);
    const outcome = await facade.requireConsumer(consumerPolicyId);
    if (outcome.kind === 'authorized') {
      promptConsumerPolicyId.current = undefined;
      setPrompt((current) => ({
        ...current,
        open: false,
        error: undefined,
        notice: undefined,
      }));
      return true;
    }
    if (outcome.kind === 'superseded') {
      const latest = facade.getSnapshot();
      const authorized = Boolean(
        latest.session
        || latest.consumerAuthorizations.some(
          (authorization) => authorization.consumerPolicyId === consumerPolicyId,
        ),
      );
      if (authorized) {
        promptConsumerPolicyId.current = undefined;
        setPrompt((current) => ({
          ...current,
          open: false,
          error: undefined,
          notice: undefined,
        }));
      }
      return authorized;
    }
    promptConsumerPolicyId.current = consumerPolicyId;
    showPrompt(
      reason,
      outcome.kind === 'failure' ? outcome.presentation.message : priorError,
      outcome.kind === 'unauthenticated',
    );
    return false;
  }, [facade, showPrompt]);

  useEffect(() => {
    const handleLoginResult = (result: BrowserAuthLoginResult) => {
      switch (result.kind) {
        case 'redirected':
          return;
        case 'authenticated':
          promptConsumerPolicyId.current = undefined;
          setPromptLoginReady(false);
          setSettingsError(undefined);
          if (result.intent === 'settings') {
            setSettingsOpen(true);
            return;
          }
          setPrompt((current) => ({
            ...current,
            open: false,
            error: undefined,
            notice: undefined,
          }));
          notify?.({ message: 'Discord 已连接', tone: 'success' });
          return;
        case 'authorized':
          promptConsumerPolicyId.current = undefined;
          setPromptLoginReady(false);
          setPrompt((current) => ({
            ...current,
            open: false,
            error: undefined,
            notice: undefined,
          }));
          notify?.({ message: 'Discord 已连接', tone: 'success' });
          return;
        case 'user-cancelled':
          if (result.intent === 'settings') {
            setSettingsOpen(false);
            setSettingsError(undefined);
            notify?.({
              message: result.presentation.message,
              tone: 'info',
            });
            return;
          }
          if (promptConsumerPolicyId.current) {
            showPrompt('required', result.presentation.message, false);
            void prepareConsumerPrompt(
              promptConsumerPolicyId.current,
              'required',
              result.presentation.message,
            );
            return;
          }
          showPrompt('required', result.presentation.message);
          return;
        case 'failure':
          if (
            result.intent === 'settings'
            && result.failure.kind === 'terminal'
            && result.failure.stage === 'oauth-callback'
          ) {
            setSettingsOpen(false);
            setSettingsError(undefined);
            notify?.({
              message: result.presentation.message,
              tone: 'error',
            });
            return;
          }
          if (result.intent === 'settings') {
            setSettingsError(result.presentation.message);
            return;
          }
          if (promptConsumerPolicyId.current) {
            showPrompt('required', result.presentation.message, false);
            void prepareConsumerPrompt(
              promptConsumerPolicyId.current,
              'required',
              result.presentation.message,
            );
            return;
          }
          showPrompt('required', result.presentation.message);
      }
    };
    return facade.subscribeLoginResults(handleLoginResult);
  }, [facade, notify, prepareConsumerPrompt, showPrompt]);

  useEffect(() => {
    facade.setSurface(isEmbed ? 'wiki-iframe' : 'wiki-top-level');
  }, [facade, isEmbed]);

  useEffect(() => {
    const consumerPolicyId = promptConsumerPolicyId.current;
    if (
      !consumerPolicyId
      || (!session && !snapshot.consumerAuthorizations.some(
        (authorization) => authorization.consumerPolicyId === consumerPolicyId,
      ))
    ) return;
    promptConsumerPolicyId.current = undefined;
    setPromptLoginReady(false);
    setPrompt((current) => ({
      ...current,
      open: false,
      error: undefined,
      notice: undefined,
    }));
  }, [session, snapshot.consumerAuthorizations]);

  useEffect(() => {
    facade.start();
    return () => facade.stop();
  }, [facade]);

  const dismissPrompt = useCallback(() => {
    facade.cancelLogin();
    promptConsumerPolicyId.current = undefined;
    setPromptLoginReady(false);
    setPrompt((current) => ({
      ...current,
      error: undefined,
      notice: undefined,
      open: false,
    }));
  }, [facade]);

  const requireSession = useCallback(async (): Promise<boolean> => {
    if (facade.getSnapshot().session) return true;
    const outcome = await facade.requireSession();
    if (outcome.kind === 'authenticated') return true;
    showPrompt(
      'required',
      outcome.kind === 'failure' ? outcome.presentation.message : undefined,
    );
    return false;
  }, [facade, showPrompt]);

  const requireConsumer = useCallback(async (
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<boolean> => {
    const current = facade.getSnapshot();
    if (
      current.session
      || current.consumerAuthorizations.some(
        (authorization) => authorization.consumerPolicyId === consumerPolicyId,
      )
    ) return true;
    return prepareConsumerPrompt(consumerPolicyId, 'required');
  }, [facade, prepareConsumerPrompt]);

  const expireSession = useCallback((consumerPolicyId?: ConsumerPolicyId) => {
    facade.expireSession();
    if (consumerPolicyId) {
      promptConsumerPolicyId.current = consumerPolicyId;
      showPrompt('expired', undefined, false);
      void prepareConsumerPrompt(consumerPolicyId, 'expired');
      return;
    }
    promptConsumerPolicyId.current = consumerPolicyId;
    showPrompt('expired');
  }, [facade, prepareConsumerPrompt, showPrompt]);

  const fetchConsumer = useCallback((
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ) => facade.fetchConsumer(consumerPolicyId, input, init), [facade]);

  const openSettings = useCallback(() => {
    if (isEmbed) return;
    setSettingsOpen(true);
    setSettingsError(undefined);
    void facade.loadSession();
  }, [facade, isEmbed]);

  const startDiscordLogin = useCallback((
    intent: 'settings' | 'prompt',
  ) => {
    setSettingsError(undefined);
    setPrompt((current) => ({
      ...current,
      error: undefined,
      notice: undefined,
    }));
    const consumerPolicyId = intent === 'prompt'
      ? promptConsumerPolicyId.current
      : undefined;
    if (consumerPolicyId) {
      if (!promptLoginReady) return;
      setPromptLoginReady(false);
      facade.startConsumerLogin(consumerPolicyId);
      return;
    }
    facade.startLogin(intent);
  }, [facade, promptLoginReady]);

  const logout = useCallback(async (): Promise<boolean> => {
    setSettingsError(undefined);
    const result = await facade.logout();
    if (result.kind === 'failure') {
      setSettingsError('退出失败，请稍后重试');
      return false;
    }
    return true;
  }, [facade]);

  const context = useMemo<AuthContextValue>(() => ({
    status,
    ...(session ? { session } : {}),
    consumerAuthorizations: snapshot.consumerAuthorizations,
    dismissPrompt,
    expireSession,
    fetchConsumer,
    logout,
    openSettings,
    requireConsumer,
    requireSession,
  }), [
    dismissPrompt,
    expireSession,
    fetchConsumer,
    logout,
    openSettings,
    requireConsumer,
    requireSession,
    session,
    snapshot.consumerAuthorizations,
    status,
  ]);

  const promptState: AuthPromptState = {
    ...prompt,
    ...(snapshot.flow.notice ? { notice: snapshot.flow.notice } : {}),
  };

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
              ...(session ? { session } : {}),
              ...(settingsError ? { error: settingsError } : {}),
              onLogin: () => startDiscordLogin('settings'),
              onLogout: () => {
                void logout();
              },
            },
          } : {})}
          prompt={{
            loginReady: promptLoginReady,
            state: promptState,
            onOpenChange: (open) => {
              if (open) {
                setPrompt((current) => ({ ...current, open: true }));
                return;
              }
              dismissPrompt();
              if (isEmbed) onPromptDismiss?.();
            },
            onLogin: () => startDiscordLogin('prompt'),
          }}
        />
      ) : null}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

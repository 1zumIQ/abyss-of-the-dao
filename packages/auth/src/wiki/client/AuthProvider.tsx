'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { useLocale } from '@daoyuan/i18n/react';
import {
  authFailureReason,
  createBrowserAuthFacade,
  getAuthMessage,
  type AuthAdapterFailure,
  type AuthFailureStage,
  type AuthMessageKey,
  isBrowserAuthLoginPending,
  type BrowserAuthFacade,
  type BrowserConsumerAuthorization,
  type BrowserAuthLoginResult,
  type BrowserAuthSnapshot,
} from '@daoyuan/auth/browser';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  type AuthPromptState,
  type AuthSessionResponse,
  type AuthStatus,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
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
  message: ReactNode;
  tone: 'info' | 'success' | 'error';
};

type AuthLoginDialogRenderProps = {
  loginPending: boolean;
  continuation?: BrowserAuthSnapshot['flow']['continuation'];
  onContinueLogin(): void;
};

export type AuthSettingsDialogRenderProps = AuthLoginDialogRenderProps & {
  open: boolean;
  onOpenChange(open: boolean): void;
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  consumerAuthorizations: readonly BrowserConsumerAuthorization[];
  error?: string;
  notice?: string;
  logoutPending: boolean;
  logoutFailed: boolean;
  onLogin(): void;
  onLogout(): void;
};

type AuthPromptDialogRenderProps = AuthLoginDialogRenderProps & {
  state: AuthPromptState;
  consumerPolicyId?: ConsumerPolicyId;
  onOpenChange(open: boolean): void;
  onLogin(): void;
};

export type AuthDialogsRenderProps = {
  isEmbed: boolean;
  settings?: AuthSettingsDialogRenderProps;
  prompt: AuthPromptDialogRenderProps;
};

/** An unexpected Auth failure, with the diagnostics the browser flow collected. */
export type AuthFailureReport = Readonly<{
  stage: AuthFailureStage;
  /** Absent for a flow that threw instead of answering; its exception is the evidence. */
  reason?: AuthAdapterFailure['reason'] | undefined;
  failureId?: string | undefined;
  details: Readonly<Record<string, unknown>>;
}>;

export type AuthProviderProps = {
  children: ReactNode;
  isEmbed?: boolean;
  /** Reports unexpected Auth failures to the delivery's failure channel. */
  reportFailure?(error: unknown, report: AuthFailureReport): void;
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
  logout: () => Promise.resolve(false),
  openSettings: () => undefined,
  // Isolated render helpers can omit the root provider. Their business
  // capability remains the write authority in that fallback.
  requireSession: () => true,
  requireConsumer: () => true,
});

function AuthConnectedNotice() {
  const { locale } = useLocale();
  return getAuthMessage('connected', locale);
}

export function AuthProvider({
  children,
  isEmbed = false,
  reportFailure,
  notify,
  onPromptDismiss,
  Dialogs,
}: AuthProviderProps) {
  const { locale } = useLocale();
  const runner = useEffectRunner();
  const [facade] = useState<BrowserAuthFacade>(() => createBrowserAuthFacade({
    surface: isEmbed ? 'wiki-iframe' : 'wiki-top-level',
    runner,
    onFailure(failure) {
      if (!failure.diagnostics || failure.kind === 'capability-unavailable') return;
      const { error, failureId, request, ...facts } = failure.diagnostics;
      reportFailure?.(error, {
        stage: failure.stage,
        reason: authFailureReason(failure),
        failureId,
        details: { ...facts, ...request },
      });
    },
  }));

  const subscribe = useCallback(
    (listener: () => void) => facade.subscribe(listener),
    [facade],
  );
  const getSnapshot = useCallback(() => facade.getSnapshot(), [facade]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const { session, status } = snapshot;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<AuthMessageKey>();
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [prompt, setPrompt] = useState<Pick<AuthPromptState, 'open' | 'reason'> & { errorKey?: AuthMessageKey; consumerPolicyId?: ConsumerPolicyId }>({
    open: false,
    reason: 'required',
  });
  const promptConsumerPolicyId = useRef<ConsumerPolicyId | undefined>(undefined);
  const promptRequestGeneration = useRef(0);

  const showPrompt = useCallback((
    reason: AuthPromptState['reason'],
    errorKey?: AuthMessageKey,
  ) => {
    setPrompt({
      open: true,
      reason,
      consumerPolicyId: promptConsumerPolicyId.current,
      ...(errorKey ? { errorKey } : {}),
    });
  }, []);

  const requestConsumerPrompt = useCallback((
    consumerPolicyId: ConsumerPolicyId,
    reason: AuthPromptState['reason'],
  ): Promise<boolean> => runPromise(Effect.gen(function* () {
      const generation = ++promptRequestGeneration.current;
      const outcome = yield* portStep(() => facade.requireConsumer(consumerPolicyId));
      if (generation !== promptRequestGeneration.current) return false;
      if (outcome.kind === 'authorized') {
        promptConsumerPolicyId.current = undefined;
        setPrompt((current) => ({
          ...current,
          open: false,
          errorKey: undefined,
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
            errorKey: undefined,
            }));
        }
        return authorized;
      }
      promptConsumerPolicyId.current = consumerPolicyId;
      showPrompt(
        reason,
        outcome.kind === 'failure' ? outcome.presentation.messageKey : undefined,
      );
      return false;
    }), { runner }), [facade, runner, showPrompt]);

  useEffect(() => {
    const handleLoginResult = (result: BrowserAuthLoginResult) => {
      promptRequestGeneration.current += 1;
      switch (result.kind) {
        case 'redirected':
          return;
        case 'authenticated':
        case 'authorized':
          promptConsumerPolicyId.current = undefined;
          setSettingsError(undefined);
          setLogoutFailed(false);
          if (result.intent === 'settings') {
            setSettingsOpen(true);
            return;
          }
          setPrompt((current) => ({
            ...current,
            open: false,
            errorKey: undefined,
          }));
          notify?.({ message: <AuthConnectedNotice />, tone: 'success' });
          return;
        case 'user-cancelled':
        case 'failure':
          if (result.intent === 'settings') {
            setSettingsOpen(true);
            setSettingsError(result.presentation.messageKey);
            return;
          }
          showPrompt('required', result.presentation.messageKey);
      }
    };
    return facade.subscribeLoginResults(handleLoginResult);
  }, [facade, notify, showPrompt]);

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
    setPrompt((current) => ({
      ...current,
      open: false,
      errorKey: undefined,
    }));
  }, [session, snapshot.consumerAuthorizations]);

  useEffect(() => {
    if (!session && snapshot.consumerAuthorizations.length === 0) return;
    setSettingsError((current) => current === 'sessionTimeout' ? undefined : current);
  }, [session, snapshot.consumerAuthorizations]);

  useEffect(() => {
    facade.start();
    return () => {
      promptRequestGeneration.current += 1;
      facade.stop();
    };
  }, [facade]);

  useEffect(() => {
    if (!isEmbed) void facade.loadSession();
  }, [facade, isEmbed]);

  const shouldReadSettings = useEffectEvent(() => settingsError !== 'sessionTimeout');
  useEffect(() => {
    if (!settingsOpen || !shouldReadSettings()) return;
    let active = true;
    const generation = facade.getSnapshot().flow.generation;
    void runPromise(portStep(() => facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID)).pipe(
      Effect.tap((result) => Effect.sync(() => {
        if (active && facade.getSnapshot().flow.generation === generation && result.kind === 'failure') {
          setSettingsError((current) => current ?? result.presentation.messageKey);
        }
      })),
    ), { runner });
    return () => { active = false; };
  }, [facade, runner, settingsOpen]);

  const dismissPrompt = useCallback(() => {
    promptRequestGeneration.current += 1;
    facade.cancelLogin();
    promptConsumerPolicyId.current = undefined;
    setPrompt((current) => ({
      ...current,
      errorKey: undefined,
      open: false,
    }));
  }, [facade]);

  const requireSession = useCallback((): Promise<boolean> => runPromise(Effect.gen(function* () {
      const generation = ++promptRequestGeneration.current;
      promptConsumerPolicyId.current = undefined;
      if (facade.getSnapshot().session) return true;
      const outcome = yield* portStep(() => facade.requireSession());
      if (generation !== promptRequestGeneration.current) return false;
      if (outcome.kind === 'authenticated') return true;
      showPrompt(
        'required',
        outcome.kind === 'failure' ? outcome.presentation.messageKey : undefined,
      );
      return false;
    }), { runner }), [facade, runner, showPrompt]);

  const requireConsumer = useCallback((
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<boolean> => {
    const current = facade.getSnapshot();
    if (
      current.session
      || current.consumerAuthorizations.some(
        (authorization) => authorization.consumerPolicyId === consumerPolicyId,
      )
    ) return Promise.resolve(true);
    return requestConsumerPrompt(consumerPolicyId, 'required');
  }, [facade, requestConsumerPrompt]);

  const expireSession = useCallback((consumerPolicyId?: ConsumerPolicyId) => {
    promptRequestGeneration.current += 1;
    facade.expireSession();
    if (consumerPolicyId) {
      promptConsumerPolicyId.current = consumerPolicyId;
      showPrompt('expired');
      void requestConsumerPrompt(consumerPolicyId, 'expired');
      return;
    }
    promptConsumerPolicyId.current = consumerPolicyId;
    showPrompt('expired');
  }, [facade, requestConsumerPrompt, showPrompt]);

  const fetchConsumer = useCallback((
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ) => facade.fetchConsumer(consumerPolicyId, input, init), [facade]);

  const openSettings = useCallback(() => {
    if (isEmbed) return;
    dismissPrompt();
    setSettingsOpen(true);
    if (!logoutFailed) setSettingsError((current) => current === 'sessionTimeout' ? current : undefined);
  }, [dismissPrompt, isEmbed, logoutFailed]);

  const startDiscordLogin = useCallback((
    intent: 'settings' | 'prompt',
  ) => {
    promptRequestGeneration.current += 1;
    setSettingsError(undefined);
    setLogoutFailed(false);
    setPrompt((current) => ({
      ...current,
      errorKey: undefined,
    }));
    const consumerPolicyId = intent === 'prompt'
      ? promptConsumerPolicyId.current
      : WIKI_APPLAUSE_CONSUMER_POLICY_ID;
    facade.startLogin(intent, consumerPolicyId ? { consumerPolicyId } : undefined);
  }, [facade]);

  const signOut = useMemo(() => Effect.gen(function* () {
      promptRequestGeneration.current += 1;
      setSettingsError(undefined);
      setLogoutPending(true);
      const result = yield* portStep(() => facade.logout());
      setLogoutPending(false);
      setLogoutFailed(result.kind === 'failure');
      if (result.kind === 'failure') {
        setSettingsError(result.presentation.messageKey);
        return false;
      }
      return true;
    }), [facade]);
  const logout = useCallback((): Promise<boolean> => runPromise(signOut, { runner }), [runner, signOut]);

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

  const loginPending = isBrowserAuthLoginPending(snapshot.flow);
  const loginFlow = {
    loginPending,
    continuation: snapshot.flow.continuation,
    onContinueLogin: () => facade.continueLogin(),
  };

  const promptState: AuthPromptState = {
    open: prompt.open,
    reason: prompt.reason,
    ...(prompt.errorKey ? { error: getAuthMessage(prompt.errorKey, locale) } : {}),
    ...(snapshot.flow.noticeKey ? { notice: getAuthMessage(snapshot.flow.noticeKey, locale) } : {}),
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
              onOpenChange: (open: boolean) => {
                if (!open) facade.cancelLogin();
                setSettingsOpen(open);
              },
              ...loginFlow,
              notice: snapshot.flow.noticeKey ? getAuthMessage(snapshot.flow.noticeKey, locale) : undefined,
              status,
              consumerAuthorizations: snapshot.consumerAuthorizations,
              logoutPending,
              logoutFailed,
              ...(session ? { session } : {}),
              ...(settingsError ? { error: getAuthMessage(settingsError, locale) } : {}),
              onLogin: () => startDiscordLogin('settings'),
              onLogout: () => {
                // Nothing awaits this sign-out, so its interruption must not reject.
                fork(signOut, { runner });
              },
            },
          } : {})}
          prompt={{
            ...loginFlow,
            state: promptState,
            consumerPolicyId: prompt.consumerPolicyId,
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

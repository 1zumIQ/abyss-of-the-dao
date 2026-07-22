'use client';

import {
  AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
  createDiscordAuthStartPath,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  encodeAuthSessionBroadcast,
  type AuthSessionResponse,
} from '@daoyuan/auth/contracts';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { useEffect, useRef, useState } from 'react';

import { WORKSHOP_MODAL_CHROME_CLASSES } from './WorkshopOverlay';

type AuthenticatedSession = Extract<AuthSessionResponse, { authenticated: true }>;

const AUTH_SESSION_CHANNEL_NAMES = [
  AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
] as const;

export type WorkshopAccountSettingsDialogProps = Readonly<{
  open: boolean;
  onOpenChange(open: boolean): void;
  returnTo: string;
}>;

function broadcastSessionChange(activeChannel?: BroadcastChannel): void {
  try {
    if (activeChannel) {
      activeChannel.postMessage(encodeAuthSessionBroadcast());
      return;
    }
    const channel = new BroadcastChannel(AUTH_SESSION_CHANNEL_NAME);
    channel.postMessage(encodeAuthSessionBroadcast());
    channel.close();
  } catch {
    // Other tabs will lazily re-check when BroadcastChannel is unavailable.
  }
}

async function fetchAuthenticatedSession(
  signal: AbortSignal,
): Promise<AuthenticatedSession | undefined> {
  const response = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error('Auth session request failed');
  const payload: unknown = await response.json();
  const decoded = decodeAuthSessionResponse(payload);
  if (!decoded) throw new Error('Invalid auth session response');
  return decoded.authenticated ? decoded : undefined;
}

export function WorkshopAccountSettingsDialog({
  open,
  onOpenChange,
  returnTo,
}: WorkshopAccountSettingsDialogProps) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<AuthenticatedSession>();
  const [error, setError] = useState<string>();
  const [logoutPending, setLogoutPending] = useState(false);
  const activeSessionChannelRef = useRef<BroadcastChannel | undefined>(undefined);
  const loginHref = createDiscordAuthStartPath({
    surface: 'settings',
    mode: 'redirect',
    returnTo,
  });

  useEffect(() => {
    if (!open) return undefined;

    let active = true;
    let requestController: AbortController | undefined;
    let requestGeneration = 0;

    async function refreshSession(): Promise<void> {
      requestController?.abort();
      const controller = new AbortController();
      requestController = controller;
      const generation = ++requestGeneration;
      setLoading(true);
      setError(undefined);
      try {
        const refreshedSession = await fetchAuthenticatedSession(controller.signal);
        if (!active || controller.signal.aborted || generation !== requestGeneration) return;
        setSession(refreshedSession);
      } catch {
        if (!active || controller.signal.aborted || generation !== requestGeneration) return;
        setSession(undefined);
        setError('账户信息暂时不可用，请稍后重试');
      } finally {
        if (active && generation === requestGeneration) setLoading(false);
      }
    }

    const onSessionChange = (event: MessageEvent<unknown>) => {
      if (decodeAuthSessionBroadcast(event.data)) void refreshSession();
    };
    const channels: BroadcastChannel[] = [];
    for (const channelName of AUTH_SESSION_CHANNEL_NAMES) {
      try {
        const channel = new BroadcastChannel(channelName);
        channel.addEventListener('message', onSessionChange);
        channels.push(channel);
        if (channelName === AUTH_SESSION_CHANNEL_NAME) {
          activeSessionChannelRef.current = channel;
        }
      } catch {
        // Opening the dialog still performs an authoritative session read.
      }
    }
    void refreshSession();

    return () => {
      active = false;
      requestGeneration += 1;
      requestController?.abort();
      const activeSessionChannel = activeSessionChannelRef.current;
      if (activeSessionChannel && channels.includes(activeSessionChannel)) {
        activeSessionChannelRef.current = undefined;
      }
      for (const channel of channels) {
        channel.removeEventListener('message', onSessionChange);
        channel.close();
      }
    };
  }, [open]);

  async function logout(): Promise<void> {
    setLogoutPending(true);
    setError(undefined);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        referrerPolicy: 'same-origin',
      });
      if (response.status !== 204) throw new Error('Logout failed');
      setSession(undefined);
      broadcastSessionChange(activeSessionChannelRef.current);
    } catch {
      setError('退出失败，请稍后重试');
    } finally {
      setLogoutPending(false);
    }
  }

  return (
    <AccountSettingsDialog
      classNames={WORKSHOP_MODAL_CHROME_CLASSES}
      open={open}
      onOpenChange={onOpenChange}
      providerLabel="Discord"
      loading={loading}
      account={session ? {
        identityKey: session.sessionKey,
        avatarUrl: session.profile.avatarUrl,
        avatarAlt: `${session.profile.displayName} 的 Discord 头像`,
        displayName: session.profile.displayName,
        secondaryLabel: `@${session.profile.username}`,
      } : undefined}
      disconnectedDescription="登录 Discord 后即可创建 MOD、编辑草稿并跟踪审核与发布进度。"
      privacyDescription="道渊只使用 Discord 的基础资料确认你的账户。"
      error={error}
      logoutPending={logoutPending}
      loginHref={loginHref}
      onLogout={() => {
        void logout();
      }}
    />
  );
}

'use client';

import { useEffect, useEffectEvent, useState } from 'react';

import { notificationChangedSignalCodec } from '@daoyuan/notifications/contracts';

const MAX_FAILED_HANDSHAKES = 3;

/**
 * Signals only invalidate HTTP snapshots. A failed subscription keeps HTTP
 * usable. Returns whether the path's first subscription attempt has settled;
 * callers read before then and reconcile once it has.
 */
export function useChangedSocket(
  path: string | null,
  onChanged: () => void,
  onRecover: () => void,
  onAuthRejected: () => void,
) {
  const [settledPath, setSettledPath] = useState<string | null>(null);
  const changed = useEffectEvent(onChanged);
  const recovered = useEffectEvent(onRecover);
  const authRejected = useEffectEvent(onAuthRejected);

  useEffect(() => {
    if (!path) return;
    let disposed = false;
    let settled = false;
    let rejected = false;
    let attempts = 0;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let handshake: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      if (disposed) return;
      retry = undefined;
      let recoveryRequested = false;
      function settle() {
        if (settled) return true;
        settled = true;
        setSettledPath(path);
        return false;
      }
      function recoverSnapshot() {
        if (recoveryRequested) return;
        recoveryRequested = true;
        // The caller reconciles the first settlement through the returned state.
        if (settle()) recovered();
      }
      const url = new URL(path!, window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        socket = new WebSocket(url);
        attempts += 1;
      } catch {
        recoverSnapshot();
        return;
      }
      // An unreachable socket must not prevent the HTTP recovery snapshot.
      handshake = setTimeout(() => {
        if (disposed) return;
        recoverSnapshot();
        socket?.close();
      }, 4000);
      socket.onopen = () => {
        if (disposed) return;
        clearTimeout(handshake);
        attempts = 0;
        if (settle()) recovered();
      };
      socket.onmessage = (event: MessageEvent<unknown>) => {
        // A malformed advisory message never becomes application data.
        if (!disposed && typeof event.data === 'string' && notificationChangedSignalCodec.safeDecodeJson(event.data).success) {
          changed();
        }
      };
      socket.onerror = () => {
        if (!disposed) recoverSnapshot();
      };
      socket.onclose = (event) => {
        clearTimeout(handshake);
        if (disposed) return;
        socket = undefined;
        if (event.code === 4401 || event.code === 4403 || event.code === 1008) {
          rejected = true;
          if (event.code === 4401) authRejected();
          else recoverSnapshot();
          return;
        }
        // Failed browser upgrades hide their HTTP status. A recovery read can
        // distinguish an expired session from a temporarily disconnected socket.
        recoverSnapshot();
        // Browsers hide upgrade rejection statuses. Stop unsupported/unauthorized
        // handshakes from retrying forever; normal tab/network recovery resumes them.
        if (attempts >= MAX_FAILED_HANDSHAKES) return;
        // Jitter keeps clients dropped by one deployment from reconnecting in lockstep.
        retry = setTimeout(connect, 1000 * 2 ** Math.max(0, attempts - 1) * (0.5 + Math.random() / 2));
      };
    }

    function resume() {
      if (document.visibilityState === 'hidden' || rejected || socket || retry !== undefined) return;
      attempts = 0;
      connect();
    }

    connect();
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      disposed = true;
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
      clearTimeout(handshake);
      clearTimeout(retry);
      socket?.close();
      // A reopened path settles on its own subscription, not a previous one.
      setSettledPath(null);
    };
  }, [path]);

  return path === null || settledPath === path;
}

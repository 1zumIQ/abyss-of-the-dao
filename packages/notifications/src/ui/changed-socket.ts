'use client';

import { useEffect, useEffectEvent, useState } from 'react';

import { notificationChangedSignalCodec } from '@daoyuan/notifications/contracts';

/** Signals only invalidate HTTP snapshots. A failed subscription keeps HTTP usable. */
export function useChangedSocket(
  path: string | null,
  onChanged: () => void,
  onAuthRejected: () => void,
) {
  const [settledPath, setSettledPath] = useState<string | null>(null);
  const changed = useEffectEvent(onChanged);
  const authRejected = useEffectEvent(onAuthRejected);

  useEffect(() => {
    if (!path) return;
    let disposed = false;
    let rejected = false;
    let attempts = 0;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let handshake: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      if (disposed || rejected) return;
      let recoveryRequested = false;
      function recoverSnapshot() {
        setSettledPath(path);
        if (recoveryRequested) return;
        recoveryRequested = true;
        changed();
      }
      const url = new URL(path!, window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        socket = new WebSocket(url);
      } catch {
        recoverSnapshot();
        return;
      }
      // An unreachable socket must not prevent the HTTP recovery snapshot.
      handshake = setTimeout(() => {
        if (disposed) return;
        setSettledPath(path);
        socket?.close();
      }, 4000);
      socket.onopen = () => {
        if (disposed) return;
        clearTimeout(handshake);
        attempts = 0;
        setSettledPath(path);
        changed();
      };
      socket.onmessage = (event: MessageEvent<unknown>) => {
        if (disposed || typeof event.data !== 'string') return;
        try {
          notificationChangedSignalCodec.decode(JSON.parse(event.data));
          changed();
        } catch {
          // A malformed advisory message never becomes application data.
        }
      };
      socket.onerror = () => {
        if (!disposed) recoverSnapshot();
      };
      socket.onclose = (event) => {
        clearTimeout(handshake);
        if (disposed) return;
        setSettledPath(path);
        if (event.code === 4401 || event.code === 4403 || event.code === 1008) {
          rejected = true;
          if (event.code === 4401) authRejected();
          else recoverSnapshot();
          return;
        }
        // Failed browser upgrades hide their HTTP status. A recovery read can
        // distinguish an expired session from a temporarily disconnected socket.
        recoverSnapshot();
        retry = setTimeout(connect, Math.min(1000 * 2 ** attempts++, 30000));
      };
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(handshake);
      clearTimeout(retry);
      socket?.close();
    };
  }, [path]);

  return path === null || settledPath === path;
}

'use client';

import { useEffect, useEffectEvent, useMemo, useRef } from 'react';

import { resolveHostTheme } from '@daoyuan/modal/embed/protocol/host-theme';
import {
  createEmbedFocusRequestMessage,
  decodeIframeToParentEmbedMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/modal/embed/protocol/messages';
import { withEmbedThemeQuery } from '@daoyuan/modal/embed/protocol/theme';

/**
 * The terms widget frame's sandbox and permissions, less its local network
 * grants: this frame shows a page of the host's own origin.
 */
const EMBED_FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups '
  + 'allow-popups-to-escape-sandbox allow-storage-access-by-user-activation';
const EMBED_FRAME_ALLOW = 'clipboard-write; fullscreen; storage-access; web-share';

/** The Wiki's embed status routes: the content is missing or failed to render. */
const EMBED_UNAVAILABLE_PATHS: ReadonlySet<string> = new Set(['/embed/not-found', '/embed/error']);

/** A frame that never announces readiness is treated as unavailable rather than left covering the page. */
const EMBED_READY_TIMEOUT_MS = 15_000;

export type EmbedFrameHostProps = Readonly<{
  /** A same-origin embed path, such as `/embed/characters/workshop/<uuid>`. */
  src: string;
  /** The frame's accessible name. */
  title: string;
  onClose(): void;
  /** The embed cannot show its content; the caller shows its own view instead. */
  onUnavailable(): void;
}>;

/**
 * The parent end of the `daoyuan-embed` protocol for a same-origin embed: a
 * full-viewport frame whose page renders its own Modal. It accepts messages
 * only from that frame, closes on the page's request or Escape, and reports
 * an embed that cannot show its content.
 */
export function EmbedFrameHost({ src, title, onClose, onUnavailable }: EmbedFrameHostProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameSrc = useMemo(() => withEmbedThemeQuery(src, resolveHostTheme()), [src]);
  const close = useEffectEvent(onClose);
  const unavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    frameRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let ready = false;
    const timeout = window.setTimeout(() => {
      if (!ready) unavailable();
    }, EMBED_READY_TIMEOUT_MS);

    function handleMessage(event: MessageEvent<unknown>): void {
      const frameWindow = frameRef.current?.contentWindow;
      if (event.origin !== window.location.origin || !frameWindow || event.source !== frameWindow) return;
      const message = decodeIframeToParentEmbedMessage(event.data);
      if (message === null) return;
      switch (message.type) {
        case 'ready':
          ready = true;
          window.clearTimeout(timeout);
          frameWindow.postMessage(
            encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
            window.location.origin,
          );
          return;
        case 'route-change':
          if (EMBED_UNAVAILABLE_PATHS.has(message.payload.path)) unavailable();
          return;
        case 'error':
          unavailable();
          return;
        case 'close':
          close();
          return;
        case 'share':
          return;
      }
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      close();
    }

    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [frameSrc]);

  return (
    <iframe
      ref={frameRef}
      className="c-embed-frame-host"
      src={frameSrc}
      title={title}
      allow={EMBED_FRAME_ALLOW}
      referrerPolicy="no-referrer"
      sandbox={EMBED_FRAME_SANDBOX}
    />
  );
}

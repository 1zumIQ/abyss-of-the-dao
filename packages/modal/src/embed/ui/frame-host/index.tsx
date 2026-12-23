'use client';

import { useEffect, useEffectEvent, useMemo, useRef } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { EMBED_FRAME_PERMISSIONS, EMBED_FRAME_SANDBOX } from '@daoyuan/embed/host/iframe-permissions';
import { resolveHostTheme } from '@daoyuan/embed/protocol/host-theme';
import {
  createEmbedFocusRequestMessage,
  decodeIframeToParentEmbedMessage,
  encodeDaoyuanEmbedMessage,
  WIKI_EMBED_ERROR_PATH,
  WIKI_EMBED_NOT_FOUND_PATH,
} from '@daoyuan/embed/protocol/messages';
import { withEmbedThemeQuery } from '@daoyuan/embed/protocol/theme';

/** No local network grants: this frame shows a page of the host's own origin. */
const EMBED_FRAME_ALLOW = EMBED_FRAME_PERMISSIONS.join('; ');

/** Why an embed shows nothing: its frame never answered, its content does not exist, or its page failed. */
export type EmbedUnavailableReason = 'ready-timeout' | 'not-found' | 'page-error';

const EMBED_UNAVAILABLE_PATHS: ReadonlyMap<string, EmbedUnavailableReason> = new Map([
  [WIKI_EMBED_NOT_FOUND_PATH, 'not-found'],
  [WIKI_EMBED_ERROR_PATH, 'page-error'],
]);

/** A frame that never announces readiness is treated as unavailable rather than left covering the page. */
const EMBED_READY_TIMEOUT_MS = 15_000;

export type EmbedFrameHostProps = Readonly<{
  /** A same-origin embed path, such as `/embed/vws/characters/<uuid>`. */
  src: string;
  /** The frame's accessible name. */
  title: string;
  onClose(): void;
  /** The embed cannot show its content; the caller shows its own view instead and decides what to report. */
  onUnavailable(reason: EmbedUnavailableReason): void;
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
  const readyDeadline = useTimerSlot();

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    frameRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    readyDeadline.arm(EMBED_READY_TIMEOUT_MS, () => { unavailable('ready-timeout'); });

    function handleMessage(event: MessageEvent<unknown>): void {
      const frameWindow = frameRef.current?.contentWindow;
      if (event.origin !== window.location.origin || !frameWindow || event.source !== frameWindow) return;
      const message = decodeIframeToParentEmbedMessage(event.data);
      if (message === null) return;
      switch (message.type) {
        case 'ready':
          readyDeadline.clear();
          frameWindow.postMessage(
            encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
            window.location.origin,
          );
          return;
        case 'route-change': {
          const reason = EMBED_UNAVAILABLE_PATHS.get(message.payload.path);
          if (reason !== undefined) unavailable(reason);
          return;
        }
        case 'error':
          unavailable('page-error');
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
      readyDeadline.clear();
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [frameSrc, readyDeadline]);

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

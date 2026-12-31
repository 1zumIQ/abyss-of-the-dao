'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';

import { ModalFrameEnvelope, useModalSurface } from '@daoyuan/modal/frame';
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
  /** Shown in the host backdrop until the framed page announces readiness. */
  loading?: ReactNode;
  /** Load a single intended entry without taking focus or locking the page. */
  warming?: boolean;
  onClose(): void;
  /** The embed cannot show its content; the caller shows its own view instead and decides what to report. */
  onUnavailable(reason: EmbedUnavailableReason): void;
}>;

function OpenFrame({ onClose }: Pick<EmbedFrameHostProps, 'onClose'>) {
  useModalSurface(onClose);
  // The child can focus its own close button before announcing readiness.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => opener?.focus({ preventScroll: true });
  }, []);

  return null;
}

/**
 * The parent end of the `daoyuan-embed` protocol for a same-origin embed: a
 * full-viewport frame whose page renders its own Modal. It accepts messages
 * only from that frame, closes on the page's request or Escape, and reports
 * an embed that cannot show its content.
 */
export function EmbedFrameHost({ src, title, loading, warming = false, onClose, onUnavailable }: EmbedFrameHostProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameSrc = useMemo(() => withEmbedThemeQuery(src, resolveHostTheme()), [src]);
  const [readySrc, setReadySrc] = useState<string>();
  const pending = loading !== undefined && readySrc !== frameSrc;
  const close = useEffectEvent(onClose);
  const unavailable = useEffectEvent(onUnavailable);
  const readyDeadline = useTimerSlot();

  useEffect(() => {
    if (!warming && !pending) frameRef.current?.focus({ preventScroll: true });
  }, [pending, warming]);

  // The focus request must reach a visible, interactive document. The ready
  // message itself can arrive before React has removed inert from the frame.
  useEffect(() => {
    if (warming || readySrc !== frameSrc) return;
    frameRef.current?.contentWindow?.postMessage(
      encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
      window.location.origin,
    );
  }, [frameSrc, readySrc, warming]);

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
          setReadySrc(frameSrc);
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

    window.addEventListener('message', handleMessage);
    return () => {
      readyDeadline.clear();
      window.removeEventListener('message', handleMessage);
    };
  }, [frameSrc, readyDeadline]);

  return (
    <>
      {warming ? null : <OpenFrame onClose={onClose} />}
      {!warming && pending ? (
        <ModalFrameEnvelope backdropClassName="c-embed-frame-loading" onDismiss={onClose}>
          {loading}
        </ModalFrameEnvelope>
      ) : null}
      <iframe
        ref={frameRef}
        className="c-embed-frame-host"
        src={frameSrc}
        title={title}
        hidden={warming}
        inert={warming || pending}
        allow={EMBED_FRAME_ALLOW}
        referrerPolicy="no-referrer"
        sandbox={EMBED_FRAME_SANDBOX}
      />
    </>
  );
}

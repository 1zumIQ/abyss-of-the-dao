import 'server-only';

import {
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  type AuthResultMessage,
} from '@/modules/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';
import type { OAuthState } from './oauth-state';

const AUTH_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
});

type OAuthCallbackResult =
  | { ok: true; grant?: string }
  | { ok: false; error: 'cancelled' | 'failed' };

type CallbackView = {
  title: string;
  description: string;
  succeeded: boolean;
};

type PopupScriptOptions = {
  requestId?: string;
  closeForSessionFallback: boolean;
};

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029');
}

function popupScript(
  message: AuthResultMessage,
  targetOrigin: string,
  options: PopupScriptOptions,
): string {
  const { requestId, closeForSessionFallback } = options;
  const channelName = requestId ? safeJson(AUTH_RESULT_CHANNEL_NAME) : 'null';
  const requestIdValue = requestId ? safeJson(requestId) : 'null';
  return `
    const message = ${safeJson(message)};
    const closeForSessionFallback = ${closeForSessionFallback ? 'true' : 'false'};
    let delivered = false;
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(message, ${safeJson(targetOrigin)});
        delivered = true;
      }
    } catch {}
    if (!delivered && ${requestId ? 'true' : 'false'}) {
      try {
        const channel = new BroadcastChannel(${channelName});
        channel.postMessage({
          schemaVersion: 1,
          type: 'auth-result',
          requestId: ${requestIdValue},
          message,
        });
        window.setTimeout(() => channel.close(), 150);
        delivered = true;
      } catch {}
    }
    if (delivered || closeForSessionFallback) {
      // Let Safari dispatch queued postMessage/BroadcastChannel events before
      // closing the script-opened popup. Embed session recovery observes this
      // close before polling through an already granted Storage Access context.
      window.setTimeout(() => window.close(), 150);
    }
    document.documentElement.dataset.complete = 'true';
  `;
}

function redirectScript(message: AuthResultMessage, returnTo: string): string {
  return `
    try {
      window.sessionStorage.setItem(
        ${safeJson(AUTH_SESSION_STORAGE_RESULT_KEY)},
        JSON.stringify(${safeJson(message)}),
      );
    } catch {}
    window.location.replace(${safeJson(returnTo)});
  `;
}

function recoveryScript(message: AuthResultMessage, targetOrigin: string): string {
  return `
    const message = ${safeJson(message)};
    const targetOrigin = ${safeJson(targetOrigin)};
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, targetOrigin);
      window.close();
    } else {
      let returnTo = '/';
      try {
        window.sessionStorage.setItem(
          ${safeJson(AUTH_SESSION_STORAGE_RESULT_KEY)},
          JSON.stringify(message),
        );
        const rawPending = window.sessionStorage.getItem(
          ${safeJson(AUTH_PENDING_REDIRECT_STORAGE_KEY)},
        );
        const pending = rawPending ? JSON.parse(rawPending) : null;
        if (pending && typeof pending.returnTo === 'string') {
          const target = new URL(pending.returnTo, targetOrigin);
          if (target.origin === targetOrigin && pending.returnTo.startsWith('/')) {
            returnTo = target.pathname + target.search + target.hash;
          }
        }
      } catch {}
      window.location.replace(new URL(returnTo, targetOrigin).toString());
    }
    document.documentElement.dataset.complete = 'true';
  `;
}

function renderCallbackPage(view: CallbackView, script: string): Response {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${view.title}</title>
  <style>
    :root{color-scheme:dark;background:#171410;color:#f1e6cf;font-family:system-ui,sans-serif}
    body{min-height:100dvh;margin:0;display:grid;place-items:center;padding:1.5rem;box-sizing:border-box}
    main{max-width:28rem;text-align:center;padding:2rem;border:0.0625rem solid #6f5a35;border-radius:1rem;background:#211c16}
    h1{font-size:1.25rem;margin:0 0 .75rem}p{font-size:.9375rem;line-height:1.7;margin:0;color:#c7b99f}
  </style>
</head>
<body>
  <main><h1>${view.title}</h1><p>${view.description}</p></main>
  <script>${script}</script>
</body>
</html>`;
  return new Response(html, {
    status: view.succeeded ? 200 : 400,
    headers: {
      ...AUTH_NO_STORE_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

export function createOAuthCallbackResponse(
  config: DiscordOAuthRuntimeConfig,
  state: OAuthState,
  result: OAuthCallbackResult,
): Response {
  const message: AuthResultMessage = {
    type: AUTH_POPUP_MESSAGE_TYPE,
    surface: state.surface,
    ...result,
  };
  const title = result.ok ? 'Discord 已连接' : result.error === 'cancelled' ? '已取消登录' : '连接失败';
  const description = state.mode === 'popup'
    ? (state.surface === 'embed' ? '登录已完成，页面会自动关闭。' : '窗口会自动关闭，你也可以返回原页面。')
    : '正在返回原页面。';
  const script = state.mode === 'popup'
    ? popupScript(message, config.authOrigin, {
      requestId: state.requestId,
      closeForSessionFallback: state.surface === 'embed',
    })
    : redirectScript(message, state.returnTo);
  return renderCallbackPage({ title, description, succeeded: result.ok }, script);
}

export function createOAuthRecoveryResponse(config: DiscordOAuthRuntimeConfig): Response {
  const message: AuthResultMessage = {
    type: AUTH_POPUP_MESSAGE_TYPE,
    ok: false,
    error: 'failed',
  };
  return renderCallbackPage({
    title: '连接失败',
    description: '认证状态已失效，正在返回原页面。',
    succeeded: false,
  }, recoveryScript(message, config.authOrigin));
}

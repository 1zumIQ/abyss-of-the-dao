import 'server-only';

import {
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  encodeAuthResultChannelMessage,
  encodeAuthResultMessage,
  type AuthResultMessage,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';
import type { OAuthState } from './oauth-state';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

const AUTH_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});

type OAuthCallbackResult =
  | { ok: true; grant?: string }
  | { ok: false; error: 'cancelled' | 'failed' };

type CallbackView = {
  title: string;
  description: string;
  succeeded: boolean;
  returnAction?: 'close' | 'back';
};

type PopupScriptOptions = {
  closeAfterOpenerPost: boolean;
  resultChannelMessage?: ReturnType<typeof encodeAuthResultChannelMessage>;
};

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029');
}

function popupScript(
  message: ReturnType<typeof encodeAuthResultMessage>,
  targetOrigin: string,
  options: PopupScriptOptions,
): string {
  const { closeAfterOpenerPost, resultChannelMessage } = options;
  const channelName = resultChannelMessage ? safeJson(AUTH_RESULT_CHANNEL_NAME) : 'null';
  return `
    const message = ${safeJson(message)};
    let delivered = false;
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(message, ${safeJson(targetOrigin)});
        delivered = true;
      }
    } catch {}
    if (!delivered && ${resultChannelMessage ? 'true' : 'false'}) {
      try {
        const channel = new BroadcastChannel(${channelName});
        channel.postMessage(${resultChannelMessage ? safeJson(resultChannelMessage) : 'null'});
        window.setTimeout(() => channel.close(), 150);
      } catch {}
    }
    if (delivered && ${closeAfterOpenerPost ? 'true' : 'false'}) {
      // Embeds close from their original page only after session confirmation;
      // a posted grant alone cannot prove that iframe Cookies are usable.
      window.setTimeout(() => window.close(), 150);
    }
    document.documentElement.dataset.complete = 'true';
  `;
}

function redirectScript(
  message: ReturnType<typeof encodeAuthResultMessage>,
  returnTo: string,
): string {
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

function recoveryScript(
  message: ReturnType<typeof encodeAuthResultMessage>,
  targetOrigin: string,
): string {
  return `
    const message = ${safeJson(message)};
    const targetOrigin = ${safeJson(targetOrigin)};
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, targetOrigin);
      window.close();
    } else {
      try {
        window.sessionStorage.setItem(
          ${safeJson(AUTH_SESSION_STORAGE_RESULT_KEY)},
          JSON.stringify(message),
        );
      } catch {}
      window.location.replace(new URL('/', targetOrigin).toString());
    }
    document.documentElement.dataset.complete = 'true';
  `;
}

function renderCallbackPage(view: CallbackView, script = '', status = view.succeeded ? 200 : 400): Response {
  if (view.returnAction) {
    script += `
      document.querySelector('button').addEventListener('click', () => {
        try {
          if (window.opener && !window.opener.closed) window.opener.focus();
        } catch {}
        ${view.returnAction === 'back' ? 'window.history.back();' : ''}
        window.close();
      });
    `;
  }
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
    button{margin-top:1.25rem;padding:.65rem 1.1rem;border:0.0625rem solid #9d824d;border-radius:.5rem;background:#352b1c;color:inherit;font:inherit;cursor:pointer}
    button:focus-visible{outline:0.125rem solid #f1e6cf;outline-offset:.2rem}
  </style>
</head>
<body>
  <main><h1>${view.title}</h1><p>${view.description}</p>${view.returnAction ? '<button type="button">返回原页面</button>' : ''}</main>
  ${script ? `<script>${script}</script>` : ''}
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      ...AUTH_NO_STORE_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': script
        ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        : "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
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
  if (state.mode === 'dpop') {
    const title = result.ok
      ? 'Discord 已连接'
      : result.error === 'cancelled' ? '已取消登录' : '连接失败';
    const description = result.ok
      ? '授权已完成，请返回原页面继续点赞；当前页面可以关闭。'
      : result.error === 'cancelled'
        ? '已取消 Discord 登录，请返回原页面重试。'
        : '受限点赞授权未能完成，请返回原页面重试。';
    const script = `
      if (window.opener && !window.opener.closed) {
        window.setTimeout(() => window.close(), 150);
      }
      document.documentElement.dataset.complete = 'true';
    `;
    return renderCallbackPage({ title, description, succeeded: result.ok }, script);
  }
  if (state.mode === 'external') {
    const title = result.ok
      ? 'Discord 已连接'
      : result.error === 'cancelled' ? '已取消登录' : '连接失败';
    const description = result.ok
      ? 'Discord 已连接，请返回 TauriTavern；当前页面可以关闭。'
      : result.error === 'cancelled'
        ? '已取消 Discord 登录，请返回 TauriTavern 重试。'
        : '登录接力未能完成，请返回 TauriTavern 重试。';
    return renderCallbackPage({ title, description, succeeded: result.ok });
  }
  const message: AuthResultMessage = {
    type: AUTH_POPUP_MESSAGE_TYPE,
    surface: state.surface,
    ...(state.requestId ? { requestId: state.requestId } : {}),
    ...result,
  };
  const encodedMessage = encodeAuthResultMessage(message);
  const title = result.ok ? 'Discord 已连接' : result.error === 'cancelled' ? '已取消登录' : '连接失败';
  const description = state.mode === 'popup'
    ? (result.ok
      ? '授权已完成，请返回原页面继续；当前页面可以关闭。'
      : '登录未完成，请返回原页面重试。')
    : '正在返回原页面。';
  const script = state.mode === 'popup'
    ? popupScript(encodedMessage, config.authOrigin, {
      closeAfterOpenerPost: state.surface !== 'embed',
      ...(state.requestId ? {
        resultChannelMessage: encodeAuthResultChannelMessage(state.requestId, message),
      } : {}),
    })
    : redirectScript(encodedMessage, state.returnTo);
  return renderCallbackPage({
    title,
    description,
    succeeded: result.ok,
    ...(state.mode === 'popup' ? { returnAction: 'close' } as const : {}),
  }, script);
}

export function createOAuthStartErrorResponse(status: 400 | 403 | 503): Response {
  return renderCallbackPage({
    title: '无法开始 Discord 登录',
    description: status === 503
      ? '登录服务暂时不可用，请返回原页面稍后重试。'
      : '登录请求已失效或无法验证，请返回原页面重新确认协议与声明后重试。',
    succeeded: false,
    returnAction: 'back',
  }, '', status);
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
  }, recoveryScript(encodeAuthResultMessage(message), config.authOrigin));
}

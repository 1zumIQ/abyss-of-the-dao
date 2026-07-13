import 'server-only';

import { NextResponse } from 'next/server';
import {
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  type AuthResultMessage,
} from '../../auth/contracts';
import type { DiscordOAuthRuntimeConfig } from './config';
import type { OAuthState } from './oauth-state';
import { AUTH_NO_STORE_HEADERS } from './response';

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029');
}

export function createOAuthCallbackResponse(
  config: DiscordOAuthRuntimeConfig,
  state: OAuthState,
  result: { ok: true; grant?: string } | { ok: false; error: 'cancelled' | 'failed' },
): NextResponse {
  const message: AuthResultMessage = {
    type: AUTH_POPUP_MESSAGE_TYPE,
    ok: result.ok,
    surface: state.surface,
    ...(result.ok
      ? (result.grant ? { grant: result.grant } : {})
      : { error: result.error }),
  };
  const messageJson = safeJson(message);
  const targetOriginJson = safeJson(config.authOrigin);
  const returnToJson = safeJson(state.returnTo);
  const storageKeyJson = safeJson(AUTH_SESSION_STORAGE_RESULT_KEY);
  const popupScript = `
    const message = ${messageJson};
    const targetOrigin = ${targetOriginJson};
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, targetOrigin);
      window.close();
    }
    document.documentElement.dataset.complete = 'true';
  `;
  const redirectScript = `
    const message = ${messageJson};
    try { window.sessionStorage.setItem(${storageKeyJson}, JSON.stringify(message)); } catch {}
    window.location.replace(${returnToJson});
  `;
  const succeeded = result.ok;
  const title = succeeded ? 'Discord 已连接' : result.error === 'cancelled' ? '已取消登录' : '连接失败';
  const description = state.mode === 'popup'
    ? (state.surface === 'embed' ? '请返回 SillyTavern 继续使用。' : '窗口会自动关闭，你也可以返回原页面。')
    : '正在返回原页面。';
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <style>
    :root{color-scheme:dark;background:#171410;color:#f1e6cf;font-family:system-ui,sans-serif}
    body{min-height:100dvh;margin:0;display:grid;place-items:center;padding:1.5rem;box-sizing:border-box}
    main{max-width:28rem;text-align:center;padding:2rem;border:0.0625rem solid #6f5a35;border-radius:1rem;background:#211c16}
    h1{font-size:1.25rem;margin:0 0 .75rem}p{font-size:.9375rem;line-height:1.7;margin:0;color:#c7b99f}
  </style>
</head>
<body>
  <main><h1>${title}</h1><p>${description}</p></main>
  <script>${state.mode === 'popup' ? popupScript : redirectScript}</script>
</body>
</html>`;
  return new NextResponse(html, {
    status: succeeded ? 200 : 400,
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

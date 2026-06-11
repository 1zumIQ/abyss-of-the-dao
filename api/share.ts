import type { CharacterData, CharacterRecord } from '../shared/character';
import data from '../public/data.json';
import { normalizeImageVersion, type ImageVersion } from '../shared/character';
import { escapeHtmlAttribute, getQueryParam, getRequestOrigin, getRequestUrl } from './http';
import { createShareId, normalizeDirectShareText, normalizeShareFragment, normalizeShareId, normalizeShareMessage, SHARE_TTL_SECONDS, type SharePayload, type ShareStore, upstashShareStore } from './share-store';

type ShareHandlersOptions = {
  createId?: () => string;
  now?: () => Date;
  store?: ShareStore;
};

type ShareRequestBody = {
  name?: unknown;
  version?: unknown;
  message?: unknown;
  fragment?: unknown;
  rev?: unknown;
};

type ShareHtmlOptions = {
  character: CharacterRecord;
  origin: string;
  message?: string;
  fragment?: string;
  version?: ImageVersion;
  rev?: 2;
  shareId?: string;
};

const SHARE_EXPIRED_QUERY = 'shareExpired';
const SHARE_EXPIRED_OG_QUERY = 'expired';
const characterData = data as CharacterData;

export function createShareHandlers(options: ShareHandlersOptions = {}) {
  const createId = options.createId ?? createShareId;
  const now = options.now ?? (() => new Date());
  const store = options.store ?? upstashShareStore;

  return {
    async POST(request: Request) {
      const origin = getRequestOrigin(request);
      const body = await readShareRequestBody(request);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const version = normalizeImageVersion(body.version);
      const message = normalizeShareMessage(body.message);
      const fragment = normalizeShareFragment(body.fragment);
      const rev = normalizeShareRev(body.rev) ?? (fragment ? 2 : undefined);

      if (!name) {
        return jsonResponse({ error: 'Name is required' }, 400);
      }

      const character = findCharacter(name);
      if (!character) {
        return jsonResponse({ error: 'Character not found' }, 404);
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const id = createId();
        const payload: SharePayload = {
          schemaVersion: 1,
          name: character.name,
          ...(version ? { version } : {}),
          ...(rev ? { rev } : {}),
          ...(message ? { message } : {}),
          ...(fragment ? { fragment } : {}),
          createdAt: now().toISOString(),
        };
        const created = await store.create(id, payload, SHARE_TTL_SECONDS);
        if (created) {
          return jsonResponse(
            {
              id,
              url: `${origin}/share/${id}`,
              expiresInSeconds: SHARE_TTL_SECONDS,
            },
            201
          );
        }
      }

      return jsonResponse({ error: 'Unable to create share link' }, 500);
    },

    async GET(request: Request) {
      const origin = getRequestOrigin(request);
      const shareId = getShareId(request);
      const wantsJson = getQueryParam(request, 'format') === 'json';
      if (shareId) {
        const payload = await store.get(shareId);
        if (!payload) {
          return wantsJson ? jsonResponse({ error: 'Share expired', expired: true }, 410) : buildExpiredShareResponse(origin);
        }

        const character = findCharacter(payload.name);
        if (!character) {
          return wantsJson ? jsonResponse({ error: 'Character not found' }, 404) : Response.redirect(origin, 302);
        }

        if (wantsJson) {
          return jsonResponse(
            {
              name: character.name,
              ...(payload.version ? { version: payload.version } : {}),
              ...(payload.rev ? { rev: payload.rev } : {}),
              ...(payload.message ? { message: payload.message } : {}),
              ...(payload.fragment ? { fragment: payload.fragment } : {}),
            },
            200
          );
        }

        return buildShareResponse({
          origin,
          character,
          message: payload.message,
          fragment: payload.fragment,
          version: payload.version,
          rev: payload.rev,
          shareId,
        });
      }

      const name = getQueryParam(request, 'name');
      const message = normalizeShareMessage(normalizeDirectShareText(getQueryParam(request, 'message')));
      const fragment = normalizeShareFragment(normalizeDirectShareText(getQueryParam(request, 'fragment')));
      const version = normalizeImageVersion(getQueryParam(request, 'version'));
      const rev = normalizeShareRev(getQueryParam(request, 'rev')) ?? (fragment ? 2 : undefined);

      if (!name) {
        return wantsJson ? jsonResponse({ error: 'Share id is required' }, 400) : Response.redirect(origin, 302);
      }

      const character = findCharacter(name);
      if (!character) {
        return wantsJson ? jsonResponse({ error: 'Character not found' }, 404) : Response.redirect(origin, 302);
      }

      return buildShareResponse({ origin, character, message, fragment, version, rev });
    },
  };
}

const defaultHandlers = createShareHandlers();

export function GET(request: Request) {
  return defaultHandlers.GET(request);
}

export function POST(request: Request) {
  return defaultHandlers.POST(request);
}

function findCharacter(name: string): CharacterRecord | undefined {
  return characterData.characters.find((c: CharacterRecord) => c.name === name || c.aliases.includes(name));
}

async function readShareRequestBody(request: Request): Promise<ShareRequestBody> {
  try {
    const body = (await request.json()) as ShareRequestBody;
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

function getShareId(request: Request): string | undefined {
  const queryId = normalizeShareId(getQueryParam(request, 'id'));
  if (queryId) return queryId;

  const requestUrl = getRequestUrl(request);
  const match = requestUrl.pathname.match(/^\/share\/([^/]+)\/?$/);
  return normalizeShareId(match?.[1]);
}

function buildShareResponse(options: ShareHtmlOptions) {
  const html = buildShareHtml(options);

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function buildExpiredShareResponse(origin: string) {
  const html = buildExpiredShareHtml(origin);

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function buildShareHtml({ character, origin, message, fragment, version, rev, shareId }: ShareHtmlOptions): string {
  const isFragmentShare = rev === 2 || Boolean(fragment);
  const title = isFragmentShare ? `${character.name} 的角色设定片段 - 《道渊》人物小全` : `${character.name} - 《道渊》人物小全`;
  const redirectParams = new URLSearchParams();
  if (shareId) {
    redirectParams.set('share', shareId);
  } else {
    redirectParams.set('name', character.name);
    if (version) {
      redirectParams.set('version', version);
    }
    if (rev) {
      redirectParams.set('rev', String(rev));
    }
    if (message) {
      redirectParams.set('message', message);
    }
    if (fragment) {
      redirectParams.set('fragment', fragment);
    }
  }
  const redirectPath = `/?${redirectParams.toString()}`;
  const ogImageUrl = new URL('/api/og', origin);
  if (shareId) {
    ogImageUrl.searchParams.set('share', shareId);
  } else {
    ogImageUrl.searchParams.set('name', character.name);
    if (version) {
      ogImageUrl.searchParams.set('version', version);
    }
    if (rev) {
      ogImageUrl.searchParams.set('rev', String(rev));
    }
    if (message) {
      ogImageUrl.searchParams.set('message', message);
    }
    if (fragment) {
      ogImageUrl.searchParams.set('fragment', fragment);
    }
  }

  return `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtmlAttribute(title)}</title>
  <meta property="og:title" content="${escapeHtmlAttribute(title)}" />
  <meta property="og:image" content="${escapeHtmlAttribute(ogImageUrl.toString())}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtmlAttribute(title)}" />
  <meta name="twitter:image" content="${escapeHtmlAttribute(ogImageUrl.toString())}" />
  <script>
    window.location.replace(${JSON.stringify(redirectPath)});
  </script>
</head>
<body>
</body>
</html>
  `;
}

function buildExpiredShareHtml(origin: string): string {
  const title = '分享已过期 - 《道渊》人物小全';
  const description = '这条分享链接已过期，点击进入《道渊》人物小全首页。';
  const redirectParams = new URLSearchParams();
  redirectParams.set(SHARE_EXPIRED_QUERY, '1');
  const redirectPath = `/?${redirectParams.toString()}`;
  const ogImageUrl = new URL('/api/og', origin);
  ogImageUrl.searchParams.set(SHARE_EXPIRED_OG_QUERY, '1');

  return `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtmlAttribute(title)}</title>
  <meta property="og:title" content="${escapeHtmlAttribute(title)}" />
  <meta property="og:description" content="${escapeHtmlAttribute(description)}" />
  <meta property="og:image" content="${escapeHtmlAttribute(ogImageUrl.toString())}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtmlAttribute(title)}" />
  <meta name="twitter:description" content="${escapeHtmlAttribute(description)}" />
  <meta name="twitter:image" content="${escapeHtmlAttribute(ogImageUrl.toString())}" />
  <script>
    window.location.replace(${JSON.stringify(redirectPath)});
  </script>
</head>
<body>
  <a href="${escapeHtmlAttribute(redirectPath)}">${escapeHtmlAttribute(description)}</a>
</body>
</html>
  `;
}

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizeShareRev(value: unknown): 2 | undefined {
  return value === 2 || value === '2' ? 2 : undefined;
}

import type { CharacterRecord } from '../domain/character';
import type { ShareRev } from '../domain/share';
import { DEFAULT_VERSION_KEY, LEGACY_SHARE_VERSION_KEY, normalizeVersionKey, type VersionKey } from '../config/versions';
import { characterPath, versionPath } from '../domain/characterRoute';
import { findDatasetCharacterByName } from './dataset';
import { escapeHtmlAttribute, getQueryParam, getRequestOrigin, getRequestUrl } from './request-url';
import {
  createShareId,
  DEFAULT_SHARE_REV,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  SHARE_TTL_SECONDS,
  type SharePayload,
  type ShareStore,
  upstashShareStore,
} from './share-store';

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
  version?: VersionKey;
  rev?: ShareRev;
  shareId?: string;
};

const SHARE_EXPIRED_QUERY = 'shareExpired';
const SHARE_EXPIRED_OG_QUERY = 'expired';

function payloadVersion(payload: SharePayload): VersionKey {
  return payload.version ?? LEGACY_SHARE_VERSION_KEY;
}

function parseRequiredConcreteVersion(value: unknown): { version?: VersionKey; response?: Response } {
  if (value === undefined || value === null || value === '') {
    return { response: jsonResponse({ error: 'Version is required' }, 400) };
  }
  const version = normalizeVersionKey(value);
  if (!version) {
    return { response: jsonResponse({ error: 'Invalid version' }, 400) };
  }
  return { version };
}

function redirectToOrigin(origin: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: new URL('/', origin).toString(),
    },
  });
}

export function createShareHandlers(options: ShareHandlersOptions = {}) {
  const createId = options.createId ?? createShareId;
  const now = options.now ?? (() => new Date());
  const store = options.store ?? upstashShareStore;

  return {
    async POST(request: Request) {
      const origin = getRequestOrigin(request);
      const body = await readShareRequestBody(request);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const message = normalizeShareMessage(body.message);
      const fragment = normalizeShareFragment(body.fragment);
      const rev = fragment ? 2 : (normalizeShareRev(body.rev) ?? DEFAULT_SHARE_REV);

      if (!name) {
        return jsonResponse({ error: 'Name is required' }, 400);
      }

      const versionResult = parseRequiredConcreteVersion(body.version);
      if (versionResult.response) return versionResult.response;
      const version = versionResult.version;
      if (!version) {
        return jsonResponse({ error: 'Invalid version' }, 400);
      }

      const character = await findDatasetCharacterByName(version, name);
      if (!character) {
        return jsonResponse({ error: 'Character not found' }, 404);
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const id = createId();
        const payload: SharePayload = {
          schemaVersion: 1,
          name: character.name,
          version,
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

        const version = payloadVersion(payload);
        const character = await findDatasetCharacterByName(version, payload.name);
        if (!character) {
          return wantsJson ? jsonResponse({ error: 'Character not found' }, 404) : redirectToOrigin(origin);
        }

        if (wantsJson) {
          return jsonResponse(
            {
              name: character.name,
              version,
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
          version,
          rev: payload.rev,
          shareId,
        });
      }

      const directVersionParam = getQueryParam(request, 'version');
      const directVersion = normalizeVersionKey(directVersionParam);
      if (!directVersionParam) {
        return wantsJson ? jsonResponse({ error: 'Version is required' }, 400) : redirectToOrigin(origin);
      }
      if (!directVersion) {
        return wantsJson ? jsonResponse({ error: 'Invalid version' }, 400) : redirectToOrigin(origin);
      }

      const name = getQueryParam(request, 'name');
      const message = normalizeShareMessage(normalizeDirectShareText(getQueryParam(request, 'message')));
      const fragment = normalizeShareFragment(normalizeDirectShareText(getQueryParam(request, 'fragment')));
      const rev = fragment ? 2 : (normalizeShareRev(getQueryParam(request, 'rev')) ?? DEFAULT_SHARE_REV);

      if (!name) {
        return wantsJson ? jsonResponse({ error: 'Share id is required' }, 400) : redirectToOrigin(origin);
      }

      const character = await findDatasetCharacterByName(directVersion, name);
      if (!character) {
        return wantsJson ? jsonResponse({ error: 'Character not found' }, 404) : redirectToOrigin(origin);
      }

      return buildShareResponse({ origin, character, message, fragment, version: directVersion, rev });
    },
  };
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

function buildLandingRedirectPath({ character, message, fragment, version, rev, shareId }: ShareHtmlOptions): string {
  const concreteVersion = version ?? LEGACY_SHARE_VERSION_KEY;
  const isFragmentShare = rev === 2 || Boolean(fragment);

  if (shareId) {
    if (!isFragmentShare) return characterPath(concreteVersion, character.name);
    const params = new URLSearchParams();
    params.set('share', shareId);
    return `${versionPath(concreteVersion)}?${params.toString()}`;
  }

  if (!isFragmentShare) {
    return characterPath(concreteVersion, character.name);
  }

  const params = new URLSearchParams();
  params.set('name', character.name);
  params.set('version', concreteVersion);
  if (rev) params.set('rev', String(rev));
  if (message) params.set('message', message);
  if (fragment) params.set('fragment', fragment);
  return `${versionPath(concreteVersion)}?${params.toString()}`;
}

function buildShareHtml({ character, origin, message, fragment, version, rev, shareId }: ShareHtmlOptions): string {
  const isFragmentShare = rev === 2 || Boolean(fragment);
  const title = isFragmentShare ? `${character.name} 的角色设定片段 - 《道渊》人物小全` : `${character.name} - 《道渊》人物小全`;
  const redirectPath = buildLandingRedirectPath({ character, origin, message, fragment, version, rev, shareId });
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
  const redirectPath = `${versionPath(DEFAULT_VERSION_KEY)}?${redirectParams.toString()}`;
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

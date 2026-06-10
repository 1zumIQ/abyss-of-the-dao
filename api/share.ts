import type { CharacterData, CharacterRecord } from '../src/domain/character';
import data from '../public/data.json';
import { escapeHtmlAttribute, getQueryParam, getRequestOrigin, getRequestUrl } from './http';
import { createShareId, normalizeShareId, normalizeShareMessage, SHARE_TTL_SECONDS, type SharePayload, type ShareStore, upstashShareStore } from './share-store';

type ShareHandlersOptions = {
  createId?: () => string;
  now?: () => Date;
  store?: ShareStore;
};

type ShareRequestBody = {
  name?: unknown;
  message?: unknown;
};

type ShareHtmlOptions = {
  character: CharacterRecord;
  origin: string;
  message?: string;
  shareId?: string;
};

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
      const message = normalizeShareMessage(body.message);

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
          ...(message ? { message } : {}),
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
      if (shareId) {
        const payload = await store.get(shareId);
        if (!payload) {
          return Response.redirect(origin, 302);
        }

        const character = findCharacter(payload.name);
        if (!character) {
          return Response.redirect(origin, 302);
        }

        return buildShareResponse({
          origin,
          character,
          message: payload.message,
          shareId,
        });
      }

      const name = getQueryParam(request, 'name');
      const message = normalizeShareMessage(getQueryParam(request, 'message'));

      if (!name) {
        return Response.redirect(origin, 302);
      }

      const character = findCharacter(name);
      if (!character) {
        return Response.redirect(origin, 302);
      }

      return buildShareResponse({ origin, character, message });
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

function buildShareHtml({ character, origin, message, shareId }: ShareHtmlOptions): string {
  const title = `${character.name} - 《道渊》人物小全`;
  const redirectPath = `/?name=${encodeURIComponent(character.name)}`;
  const ogImageUrl = new URL('/api/og', origin);
  if (shareId) {
    ogImageUrl.searchParams.set('share', shareId);
  } else {
    ogImageUrl.searchParams.set('name', character.name);
    if (message) {
      ogImageUrl.searchParams.set('message', message);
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

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

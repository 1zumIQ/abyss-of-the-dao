import type { CharacterData, CharacterRecord } from '../src/domain/character';
import data from '../public/data.json';

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}

function getRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const host = firstHeaderValue(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? requestUrl.host;
  const protocol = firstHeaderValue(request.headers.get('x-forwarded-proto')) ?? requestUrl.protocol.replace(/:$/, '');
  const origin = `${protocol}://${host}`;

  return origin;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const name = requestUrl.searchParams.get('name') || undefined;
  const message = requestUrl.searchParams.get('message') || undefined;
  const origin = getRequestOrigin(request);

  if (!name) {
    return Response.redirect(origin, 302);
  }

  const characterData = data as CharacterData;
  const character = characterData.characters.find(
    (c: CharacterRecord) => c.name === name || c.aliases.includes(name)
  );

  if (!character) {
    return Response.redirect(origin, 302);
  }

  const title = `${character.name} - 《道渊》人物小全`;
  const description = character.description || `${character.name}的详情与介绍`;
  const redirectPath = `/?name=${encodeURIComponent(character.name)}`;
  const ogImageUrl = new URL('/api/og', origin);
  ogImageUrl.searchParams.set('name', character.name);
  if (message) {
    ogImageUrl.searchParams.set('message', message);
  }

  const html = `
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
</body>
</html>
  `;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

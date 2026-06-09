import type { CharacterData, CharacterRecord } from '../src/domain/character';
import data from '../public/data.json';
import { escapeHtmlAttribute, getQueryParam, getRequestOrigin } from './http';

export function GET(request: Request) {
  const name = getQueryParam(request, 'name');
  const message = getQueryParam(request, 'message');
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

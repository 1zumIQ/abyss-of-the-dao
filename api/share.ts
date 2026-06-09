import type { CharacterData, CharacterRecord } from '../src/domain/character';
import data from '../public/data.json';

export const config = {
  runtime: 'edge',
};

export default function handler(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const name = searchParams.get('name');
  const message = searchParams.get('message');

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
  
  let ogImageUrl = `${origin}/api/og?name=${encodeURIComponent(character.name)}`;
  if (message) {
    ogImageUrl += `&message=${encodeURIComponent(message)}`;
  }

  const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${ogImageUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${ogImageUrl}" />
  <script>
    window.location.replace('/?name=' + encodeURIComponent('${character.name}'));
  </script>
</head>
<body>
</body>
</html>
  `;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

import { readAuthSessionRuntimeConfig } from '@/server/auth/config';
import { AUTH_NO_STORE_HEADERS, authServiceUnavailable } from '@/server/auth/response';
import { readRequestSession } from '@/server/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const requestSession = await readRequestSession(request, config);
    if (!requestSession?.session.avatarHash) {
      return new Response(null, { status: requestSession ? 404 : 401, headers: AUTH_NO_STORE_HEADERS });
    }
    const { id, avatarHash } = requestSession.session;
    const discord = await fetch(
      `https://cdn.discordapp.com/avatars/${encodeURIComponent(id)}/${encodeURIComponent(avatarHash)}.webp?size=128`,
      { cache: 'no-store', signal: AbortSignal.timeout(5_000) },
    );
    const contentType = discord.headers.get('content-type') ?? '';
    const contentLength = Number(discord.headers.get('content-length') ?? '0');
    if (!discord.ok || !contentType.startsWith('image/') || contentLength > 1024 * 1024) {
      return new Response(null, { status: 502, headers: AUTH_NO_STORE_HEADERS });
    }
    const body = await discord.arrayBuffer();
    if (body.byteLength > 1024 * 1024) {
      return new Response(null, { status: 502, headers: AUTH_NO_STORE_HEADERS });
    }
    return new Response(body, {
      status: 200,
      headers: {
        ...AUTH_NO_STORE_HEADERS,
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return authServiceUnavailable();
  }
}

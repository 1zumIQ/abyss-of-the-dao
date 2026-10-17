import {
  AUTH_NO_STORE_HEADERS,
  authServiceUnavailable,
  fetchDiscordAvatar,
  readAuthSessionRuntimeConfig,
  readRequestSession,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const requestSession = await readRequestSession(request, config);
    if (!requestSession?.session.avatarHash) {
      return new Response(null, { status: requestSession ? 404 : 401, headers: AUTH_NO_STORE_HEADERS });
    }
    return await fetchDiscordAvatar({
      id: requestSession.session.id,
      avatarHash: requestSession.session.avatarHash,
    });
  } catch {
    return authServiceUnavailable();
  }
}

import {
  AUTH_NO_STORE_HEADERS,
  authServiceUnavailable,
  fetchDiscordAvatar,
  readAuthSessionRuntimeConfig,
  readRequestSession,
  logAuthRequestFailure,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'read_session';
    const requestSession = await readRequestSession(request, config);
    if (!requestSession?.session.avatarHash) {
      return new Response(null, { status: requestSession ? 404 : 401, headers: AUTH_NO_STORE_HEADERS });
    }
    stage = 'fetch_avatar';
    return await fetchDiscordAvatar({
      id: requestSession.session.id,
      avatarHash: requestSession.session.avatarHash,
    });
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('read_discord_avatar', stage, error));
  }
}

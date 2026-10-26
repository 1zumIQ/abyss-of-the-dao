import {
  defineAuthRoute,
  fetchDiscordAvatar,
  readAuthSessionRuntimeConfig,
  readRequestSession,
} from '@/platform/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = defineAuthRoute({
  operation: 'read_discord_avatar',
  async handler(request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('read_session');
    const requestSession = await readRequestSession(request, config);
    if (!requestSession?.session.avatarHash) {
      return new Response(null, { status: requestSession ? 404 : 401 });
    }
    stage('fetch_avatar');
    return await fetchDiscordAvatar({
      id: requestSession.session.id,
      avatarHash: requestSession.session.avatarHash,
    });
  },
});

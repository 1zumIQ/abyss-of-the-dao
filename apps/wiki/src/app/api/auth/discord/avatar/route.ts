import {
  defineAuthRoute,
  fetchDiscordAvatar,
  readAuthSessionRuntimeConfig,
  readRequestSession,
} from '@/platform/auth/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = defineAuthRoute({
  operation: 'read_discord_avatar',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readAuthSessionRuntimeConfig();
      stage('read_session');
      const requestSession = yield* portStep(() => readRequestSession(request, config));
      if (!requestSession?.session.avatarHash) {
        return new Response(null, { status: requestSession ? 404 : 401 });
      }
      const { id, avatarHash } = requestSession.session;
      stage('fetch_avatar');
      return yield* portStep(() => fetchDiscordAvatar({ id, avatarHash }));
    }));
  },
});

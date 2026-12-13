import { NextResponse } from 'next/server';
import {
  authError,
  decryptDiscordSessionToken,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
} from '@/platform/auth/server';
import {
  parseEmbedBootstrapRequest,
  redeemEmbedGrant,
} from '@daoyuan/auth/wiki/embed-session';
import {
  createRuntimeEmbedGrantRepository,
} from '@/platform/auth/repositories';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'bootstrap_embed_session',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readAuthSessionRuntimeConfig();
      stage('parse_request');
      const grant = yield* portStep(() => parseEmbedBootstrapRequest(request));
      if (!grant) return authError('INVALID_REQUEST', 400);
      stage('redeem_grant');
      const token = yield* portStep(() => redeemEmbedGrant(
        grant,
        createRuntimeEmbedGrantRepository(config.environment),
      ));
      if (!token) return authError('UNAUTHORIZED', 401);
      stage('verify_session');
      yield* portStep(() => decryptDiscordSessionToken(token, config));
      stage('set_cookie');
      const response = new NextResponse(null, { status: 204 });
      setAuthCookie(response, config, 'embed', token);
      return response;
    }));
  },
});

import {
  authJson,
  authServiceUnavailable,
  readAuthSessionRuntimeConfig,
  readRequestSession,
  toAuthSessionResponse,
} from '@/modules/auth/server';
import { encodeAuthSessionResponse } from '@/modules/auth/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const requestSession = await readRequestSession(request, config);
    const session = requestSession
      ? toAuthSessionResponse(requestSession.session)
      : { authenticated: false as const };
    return authJson(encodeAuthSessionResponse(session));
  } catch {
    return authServiceUnavailable();
  }
}

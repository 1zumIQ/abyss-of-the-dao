import {
  authJson,
  authServiceUnavailable,
  clearPrimarySessionCookie,
  clearSessionCookies,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  toAuthSessionResponse,
  logAuthRequestFailure,
} from '@/modules/auth/server';
import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'inspect_session';
    const inspection = await inspectRequestSession(request, config);
    const session = inspection.authenticated
      ? toAuthSessionResponse(inspection.requestSession.session)
      : { authenticated: false as const, reason: inspection.reason };
    stage = 'response';
    const response = authJson(encodeAuthSessionResponse(session));
    if (!inspection.authenticated && inspection.reason === 'session-invalid') {
      clearSessionCookies(response, config);
    } else if (
      inspection.authenticated
      && inspection.requestSession.source === 'embed'
    ) {
      // A successful fallback means any primary Cookie on this request was
      // unusable. Expiring it prevents every later read from retrying stale bytes.
      clearPrimarySessionCookie(response, config);
    }
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('read_session', stage, error));
  }
}

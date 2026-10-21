import {
  authJson,
  authServiceUnavailable,
  clearAuthCookies,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  toAuthSessionResponse,
} from '@/modules/auth/server';
import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const inspection = await inspectRequestSession(request, config);
    const session = inspection.authenticated
      ? toAuthSessionResponse(inspection.requestSession.session)
      : { authenticated: false as const, reason: inspection.reason };
    const response = authJson(encodeAuthSessionResponse(session));
    if (!inspection.authenticated && inspection.reason === 'session-invalid') {
      clearAuthCookies(response, config, 'primary', 'embed');
    } else if (
      inspection.authenticated
      && inspection.requestSession.source === 'embed'
    ) {
      // A successful fallback means any primary Cookie on this request was
      // unusable. Expiring it prevents every later read from retrying stale bytes.
      clearAuthCookies(response, config, 'primary');
    }
    return response;
  } catch {
    return authServiceUnavailable();
  }
}

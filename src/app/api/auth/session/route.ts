import { readAuthSessionRuntimeConfig } from '../../../../server/auth/config';
import { authJson, authServiceUnavailable } from '../../../../server/auth/response';
import { readRequestSession, toAuthSessionResponse } from '../../../../server/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const requestSession = await readRequestSession(request, config);
    return authJson(requestSession ? toAuthSessionResponse(requestSession.session) : { authenticated: false });
  } catch {
    return authServiceUnavailable();
  }
}

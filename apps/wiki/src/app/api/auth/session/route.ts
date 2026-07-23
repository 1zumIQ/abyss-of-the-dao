import {
  authJson,
  authServiceUnavailable,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  toAuthSessionResponse,
} from '@/modules/auth/server';
import { encodeAuthSessionResponse } from '@/modules/auth/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const config = readAuthSessionRuntimeConfig();
    const inspection = await inspectRequestSession(request, config);
    const session = inspection.authenticated
      ? toAuthSessionResponse(inspection.requestSession.session)
      : { authenticated: false as const, reason: inspection.reason };
    return authJson(encodeAuthSessionResponse(session));
  } catch {
    return authServiceUnavailable();
  }
}

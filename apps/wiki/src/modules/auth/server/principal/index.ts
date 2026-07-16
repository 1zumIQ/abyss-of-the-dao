import 'server-only';

import { readRequestSession } from '@/modules/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@/modules/auth/server';

export type AuthPrincipal = Readonly<{
  provider: 'discord';
  subject: string;
}>;

export async function readAuthPrincipal(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<AuthPrincipal | null> {
  const config = readAuthSessionRuntimeConfig(env);
  const requestSession = await readRequestSession(request, config);
  return requestSession
    ? { provider: 'discord', subject: requestSession.session.id }
    : null;
}

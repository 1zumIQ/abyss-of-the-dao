export const PROFILE_NAME = '道友';

export function authenticatedSessionResponse(): Response {
  return Response.json({
    schemaVersion: 2,
    data: {
      authenticated: true,
      profile: {
        username: 'dao_user',
        displayName: PROFILE_NAME,
        avatarUrl: null,
      },
      sessionKey: 's'.repeat(24),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
  });
}

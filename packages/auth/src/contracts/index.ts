import { z } from 'zod';

export const discordSubjectSchema = z.string().regex(/^\d{1,32}$/u);
export const discordUsernameSchema = z.string().min(1).max(80);
export const discordDisplayNameSchema = z.string().min(1).max(100);
export const discordAvatarHashSchema = z.string()
  .regex(/^(?:a_)?[a-f0-9]{1,128}$/u)
  .nullable();

export const authPrincipalSchema = z.strictObject({
  provider: z.literal('discord'),
  subject: discordSubjectSchema,
});

export const authIdentitySnapshotSchema = z.strictObject({
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
});

/** NumericDate from the authenticated session's protected JWT `iat` claim. */
export const authSessionIssuedAtSchema = z.number().int().nonnegative().max(253_402_300_799);

export const verifiedAuthSessionSchema = z.strictObject({
  principal: authPrincipalSchema,
  identitySnapshot: authIdentitySnapshotSchema,
  issuedAt: authSessionIssuedAtSchema,
});

export type AuthPrincipal = z.infer<typeof authPrincipalSchema>;
export type AuthIdentitySnapshot = z.infer<typeof authIdentitySnapshotSchema>;
export type VerifiedAuthSession = z.infer<typeof verifiedAuthSessionSchema>;

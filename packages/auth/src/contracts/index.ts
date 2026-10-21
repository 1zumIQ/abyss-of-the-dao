import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { z } from 'zod';

export {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
  authSessionBroadcastCodec,
  authSessionKeySchema,
  authSessionResponseCodec,
  authSessionUnauthenticatedReasonSchema,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  isAuthSessionKey,
  isAuthSessionResponse,
  type AuthProfile,
  type AuthSessionBroadcast,
  type AuthSessionResponse,
  type AuthSessionUnauthenticatedReason,
} from './browser-session';

export { AUTH_FAILURE_ID_HEADER, readAuthFailureId } from './failure-id';
export * from './browser-flow';
export * from './dpop-consumer';
export * from './embed-cookie-probe';
export * from './legal';
export { workshopAuthRecoveryCodec } from './workshop-auth-recovery';

export {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptCreateResponse,
  decodeExternalAuthAttemptResultRequest,
  decodeExternalAuthAttemptResultResponse,
  decodeExternalAuthCapabilityRequest,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthCapabilityRequest,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenRequest,
  externalAuthAttemptCreateRequestCodec,
  externalAuthAttemptCreateResponseCodec,
  externalAuthAttemptIdSchema,
  externalAuthAttemptResultRequestCodec,
  externalAuthAttemptResultResponseCodec,
  externalAuthBridgeIdSchema,
  externalAuthCapabilityRequestCodec,
  externalAuthEmbedReturnToSchema,
  externalAuthHostCapabilityCodec,
  externalAuthOpenRequestCodec,
  externalAuthPollSecretSchema,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  type ExternalAuthAttemptCreateRequest,
  type ExternalAuthAttemptCreateResponse,
  type ExternalAuthAttemptResultRequest,
  type ExternalAuthAttemptResultResponse,
  type ExternalAuthCapabilityRequest,
  type ExternalAuthHostCapability,
  type ExternalAuthNavigator,
  type ExternalAuthOpenRequest,
} from './external-embed-auth';

export {
  AUTH_RETURN_TO_MAX_CHARS,
  AUTH_RETURN_TO_MAX_HASH_CHARS,
  AUTH_RETURN_TO_MAX_PATHNAME_CHARS,
  AUTH_RETURN_TO_MAX_SEARCH_CHARS,
  DISCORD_AUTH_START_SCHEMA_VERSION,
  authReturnToPathSchema,
  decodeDiscordAuthStartRequest,
  decodeDiscordAuthStartResponse,
  discordAuthStartRequestCodec,
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartRequest,
  encodeDiscordAuthStartResponse,
  normalizeAuthReturnTo,
  normalizeAuthReturnToLocation,
  type AuthReturnToPath,
  type DiscordAuthStartRequest,
  type DiscordAuthStartResponse,
  type DiscordAuthSurface,
  type DiscordAuthWindowMode,
} from './discord-navigation';

export const discordSubjectSchema = z.string().regex(/^\d{1,32}$/u);
export const discordUsernameSchema = z.string().min(1).max(80);
export const discordDisplayNameSchema = z.string().min(1).max(100);
export const discordAvatarHashSchema = z.string()
  .regex(/^(?:a_)?[a-f0-9]{1,128}$/u)
  .nullable();

const forbiddenPublicDisplayNameCodePointPattern =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

/**
 * Canonical public identity text. This is intentionally narrower than the raw
 * Discord session snapshot: public projections must be safe to copy into
 * signed Registry artifacts without changing their bytes or rendering order.
 */
export const discordPublicDisplayNameSchema = z.string()
  .min(1)
  .max(100)
  .superRefine((value, context) => {
    if (!isWellFormedUnicode(value)) {
      context.addIssue({
        code: 'custom',
        message: 'Public Discord display names must contain well-formed Unicode',
      });
    }
    if (value !== value.trim()) {
      context.addIssue({
        code: 'custom',
        message: 'Public Discord display names must not contain surrounding whitespace',
      });
    }
    if (value !== value.normalize('NFC')) {
      context.addIssue({
        code: 'custom',
        message: 'Public Discord display names must use NFC normalization',
      });
    }
    if (forbiddenPublicDisplayNameCodePointPattern.test(value)) {
      context.addIssue({
        code: 'custom',
        message: 'Public Discord display names must not contain control characters',
      });
    }
  });

export const authPrincipalSchema = z.strictObject({
  provider: z.literal('discord'),
  subject: discordSubjectSchema,
});

export const authIdentitySnapshotSchema = z.strictObject({
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
});

const discordPublicDisplayNameProjectionSchema = authIdentitySnapshotSchema.transform(
  (snapshot, context) => {
    for (const candidate of [snapshot.displayName, snapshot.username]) {
      if (
        !isWellFormedUnicode(candidate)
        || forbiddenPublicDisplayNameCodePointPattern.test(candidate)
      ) {
        continue;
      }
      const projected = discordPublicDisplayNameSchema.safeParse(
        candidate.trim().normalize('NFC'),
      );
      if (projected.success) return projected.data;
    }
    context.addIssue({
      code: 'custom',
      message: 'Discord identity has no safe public display name',
    });
    return z.NEVER;
  },
);

export function deriveDiscordPublicDisplayName(
  identitySnapshot: AuthIdentitySnapshot,
): DiscordPublicDisplayName {
  return discordPublicDisplayNameProjectionSchema.parse(identitySnapshot);
}

/** NumericDate from the authenticated session's protected JWT `iat` claim. */
export const authSessionIssuedAtSchema = z.number().int().nonnegative().max(253_402_300_799);

export const verifiedAuthSessionSchema = z.strictObject({
  principal: authPrincipalSchema,
  identitySnapshot: authIdentitySnapshotSchema,
  issuedAt: authSessionIssuedAtSchema,
});

export type AuthPrincipal = z.infer<typeof authPrincipalSchema>;
export type AuthIdentitySnapshot = z.infer<typeof authIdentitySnapshotSchema>;
export type DiscordPublicDisplayName = z.infer<typeof discordPublicDisplayNameSchema>;
export type VerifiedAuthSession = z.infer<typeof verifiedAuthSessionSchema>;

/** Public author avatars deliberately expose the Discord account ID in the URL. */
export const discordPublicAvatarUrlSchema = z.string().regex(
  /^https:\/\/cdn\.discordapp\.com\/avatars\/[0-9]{1,32}\/(?:a_)?[a-f0-9]{1,128}\.webp\?size=128$/u,
);

export function createDiscordPublicAvatarUrl(subject: string, avatarHash: string | null): string | null {
  return avatarHash === null ? null : discordPublicAvatarUrlSchema.parse(
    `https://cdn.discordapp.com/avatars/${subject}/${avatarHash}.webp?size=128`,
  );
}

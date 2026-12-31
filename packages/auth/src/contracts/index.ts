import { isWellFormedUnicode } from '@daoyuan/schema/text';
import * as z from 'zod';

export {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_SESSION_CHANNEL_NAME,
  authSessionKeySchema,
  authSessionResponseCodec,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  isAuthSessionKey,
  type AuthProfile,
  type AuthSessionBroadcast,
  type AuthSessionResponse,
  type AuthSessionUnauthenticatedReason,
} from './browser-session';

export { AUTH_FAILURE_ID_HEADER, readAuthFailureId } from './failure-id';
export * from './browser-flow';
export * from './dpop-consumer';
export * from './embed-cookie-probe';
export * from './external-auth/attempt-start';
export * from './legal';
export { workshopAuthRecoveryCodec } from './external-auth/workshop-recovery';

export {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  decodeExternalAuthCapabilityRequest,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenFailure,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthCapabilityRequest,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenFailure,
  encodeExternalAuthOpenRequest,
  type ExternalAuthCapabilityRequest,
  type ExternalAuthHostCapability,
  type ExternalAuthNavigator,
  type ExternalAuthOpenRequest,
} from './external-auth/messages';
export * from './external-auth/return-path';

export {
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptResultResponse,
  externalAuthAttemptCreateResponseCodec,
  externalAuthAttemptResultResponseCodec,
  externalAuthPollSecretSchema,
  type ExternalAuthAttemptCreateRequest,
  type ExternalAuthAttemptCreateResponse,
  type ExternalAuthAttemptResultRequest,
  type ExternalAuthAttemptResultResponse,
} from './external-embed-auth';

export {
  AUTH_RETURN_TO_MAX_CHARS,
  AUTH_RETURN_TO_MAX_HASH_CHARS,
  AUTH_RETURN_TO_MAX_PATHNAME_CHARS,
  AUTH_RETURN_TO_MAX_SEARCH_CHARS,
  DISCORD_AUTH_START_SCHEMA_VERSION,
  authReturnToPathSchema,
  authSurfaceSchema,
  discordAuthStartRequestCodec,
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartRequest,
  encodeDiscordAuthStartResponse,
  normalizeAuthReturnTo,
  normalizeAuthReturnToLocation,
  normalizeWorkshopAuthReturnTo,
  type AuthReturnToPath,
  type AuthSurface,
  type DiscordAuthStartRequest,
  type DiscordAuthStartResponse,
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

export const authIdentitySnapshotSchema = z.strictObject({
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
});

export type DiscordIdentity = Readonly<AuthIdentitySnapshot & { id: z.output<typeof discordSubjectSchema> }>;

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

export type AuthPrincipal = Readonly<{ provider: 'discord'; subject: DiscordIdentity['id'] }>;
export type AuthIdentitySnapshot = z.infer<typeof authIdentitySnapshotSchema>;
export type DiscordPublicDisplayName = z.infer<typeof discordPublicDisplayNameSchema>;
export type VerifiedAuthSession = Readonly<{
  principal: AuthPrincipal;
  identitySnapshot: AuthIdentitySnapshot;
  /** NumericDate from the authenticated session's protected JWT `iat` claim. */
  issuedAt: number;
}>;

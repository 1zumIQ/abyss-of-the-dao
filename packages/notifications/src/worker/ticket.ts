import 'server-only';

import * as Effect from 'effect/Effect';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';

const TICKET_LIFETIME_SECONDS = 60;
const TICKET_AUDIENCE = 'daoyuan-notification-ticket';
const TICKET_TYPE = 'daoyuan-notification-ticket+jwe';
const ticketClaimsSchema = z.object({
  account: z.string().min(1).max(128),
  sessionExpiresAt: z.number().int().positive(),
});

type NotificationIdentity = Readonly<{ account: string; expiresAt: number }>;

/**
 * Some embedded WebViews send the session cookie with fetch but not on a socket
 * handshake (#82). A brief encrypted ticket, carried as a subprotocol so that it stays
 * out of URLs and logs, stands in for the cookie on that handshake only. Its own
 * audience and type keep a ticket and a session cookie from passing as each other.
 */
export function issueNotificationTicket(identity: NotificationIdentity, sessionSecret: Uint8Array, now: number): Promise<string> {
  const issuedAt = Math.floor(now / 1_000);
  return new EncryptJWT({ account: identity.account, sessionExpiresAt: identity.expiresAt })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: TICKET_TYPE })
    .setAudience(TICKET_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + TICKET_LIFETIME_SECONDS)
    .encrypt(new Uint8Array(sessionSecret));
}

/** The ticket's identity, or null for any ticket that does not verify. */
export const verifyNotificationTicket = Effect.fn('notifications.verify-ticket')(function* (
  ticket: string,
  sessionSecret: Uint8Array,
  now: number,
) {
  const verified = portStep(() => jwtDecrypt(ticket, new Uint8Array(sessionSecret), {
    audience: TICKET_AUDIENCE,
    currentDate: new Date(now),
    keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  })).pipe(Effect.flatMap(({ payload, protectedHeader }) => Effect.try({
    try: (): NotificationIdentity | null => {
      if (protectedHeader.typ !== TICKET_TYPE) return null;
      const { account, sessionExpiresAt } = ticketClaimsSchema.parse(payload);
      return sessionExpiresAt > now ? { account, expiresAt: sessionExpiresAt } : null;
    },
    catch: (cause) => cause,
  })));
  // A ticket that fails to decrypt or to parse is no ticket: the handshake is unauthenticated.
  return yield* Effect.orElseSucceed(verified, () => null);
});

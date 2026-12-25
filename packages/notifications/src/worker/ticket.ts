import 'server-only';

import * as Effect from 'effect/Effect';
import { EncryptJWT, jwtDecrypt } from 'jose';
import * as z from 'zod';

import { declareTokenRejection } from '@daoyuan/auth/session/server';
import { portStep } from '@daoyuan/effect-kit/ports';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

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

/**
 * The ticket's identity, or null for a ticket that is expired, forged or not
 * one of ours: the handshake is then unauthenticated. What `jose` raises
 * beyond its own errors is this Worker's fault and stays a defect.
 */
export const verifyNotificationTicket = Effect.fn('notifications.verify-ticket')(function* (
  ticket: string,
  sessionSecret: Uint8Array,
  now: number,
) {
  const verified = yield* portStep(() => jwtDecrypt(ticket, new Uint8Array(sessionSecret), {
    audience: TICKET_AUDIENCE,
    currentDate: new Date(now),
    keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  }), declareTokenRejection).pipe(
    // A rejected ticket is an ordinary answer that needs no record: 401.
    Effect.orElseSucceed(() => null),
  );
  if (verified === null || verified.protectedHeader.typ !== TICKET_TYPE) return null;
  const claims = ticketClaimsSchema.safeParse(verified.payload);
  if (!claims.success || claims.data.sessionExpiresAt <= now) return null;
  return { account: claims.data.account, expiresAt: claims.data.sessionExpiresAt } satisfies NotificationIdentity;
}, withFailurePhase('notification_ticket_verify'));

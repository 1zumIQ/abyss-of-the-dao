import 'server-only';

import { errors } from 'jose';

/** What a token itself got wrong, as a bounded category that names no claim, key or value. */
export type TokenRejection = 'expired' | 'signature' | 'claims' | 'malformed';

/**
 * The category of a rejection `jose` raised for a token, or undefined for any
 * other failure. `jose` declares everything a sender can get wrong as a
 * `JOSEError`; what it raises otherwise, such as a Web Crypto key import that
 * failed, is this server's fault and says nothing about the token.
 */
export function readTokenRejection(raised: unknown): TokenRejection | undefined {
  if (!(raised instanceof errors.JOSEError)) return undefined;
  if (raised instanceof errors.JWTExpired) return 'expired';
  if (raised instanceof errors.JWTClaimValidationFailed) return 'claims';
  return raised instanceof errors.JWSSignatureVerificationFailed || raised instanceof errors.JWEDecryptionFailed
    ? 'signature' : 'malformed';
}

/** The declared failure of a `jose` call: the token's rejection. Anything else stays a defect. */
export function declareTokenRejection(raised: unknown): errors.JOSEError | undefined {
  return raised instanceof errors.JOSEError ? raised : undefined;
}

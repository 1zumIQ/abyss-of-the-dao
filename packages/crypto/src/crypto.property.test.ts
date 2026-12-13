import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import {
  deriveEd25519PublicKey,
  generateEd25519KeyPair,
  isStrictEd25519PublicKey,
  signEd25519,
} from '@daoyuan/crypto/ed25519-keys';
import { hasBearerSecret, readBearerCredential, secretsEqual } from '@daoyuan/crypto/secret';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('Ed25519 signature integrity & constant-time secret comparison', () => {
  it('guarantees secretsEqual matches exact string equality across arbitrary Unicode, length shifts, and NUL bytes', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string({ maxLength: 64 }), fc.constantFrom('', '\0', 'secret', 'secret\0', '密钥')),
        fc.oneof(fc.string({ maxLength: 64 }), fc.constantFrom('', '\0', 'secret', 'secret\0', '密钥')),
        (left, right) => {
          expect(secretsEqual(left, right)).toBe(left === right);
          expect(secretsEqual(left, left)).toBe(true);
        },
      ),
      { numRuns: 250, seed: 20261208 },
    );
  });

  it('enforces exact Bearer credential parsing and rejects prefix, suffix, scheme, or length violations', () => {
    const tokenArb = fc.stringMatching(/^[A-Za-z0-9._~+/-]{1,48}$/u);
    fc.assert(
      fc.property(tokenArb, tokenArb, (expected, presented) => {
        const req = new Request('https://example.test/api', {
          headers: { authorization: `Bearer ${presented}` },
        });
        expect(readBearerCredential(req)).toBe(presented);
        expect(hasBearerSecret(req, expected)).toBe(presented === expected);

        const wrongScheme = new Request('https://example.test/api', {
          headers: { authorization: `bearer ${expected}` },
        });
        expect(readBearerCredential(wrongScheme)).toBeNull();
        expect(hasBearerSecret(wrongScheme, expected)).toBe(false);

        const overLimit = new Request('https://example.test/api', {
          headers: { authorization: `Bearer ${expected}` },
        });
        expect(readBearerCredential(overLimit, expected.length - 1)).toBeNull();
      }),
      { numRuns: 150, seed: 20261209 },
    );
  });

  it('proves Ed25519 sign/verify round-trip, strict public-key validity, and single-bit tamper rejection', async () => {
    const keyPair = await runPromise(generateEd25519KeyPair());
    expect(await runPromise(deriveEd25519PublicKey(keyPair.privateKey))).toEqual(keyPair.publicKey);
    expect(await runPromise(isStrictEd25519PublicKey(keyPair.publicKey))).toBe(true);

    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ minLength: 1, maxLength: 256 }),
        fc.integer({ min: 0, max: 511 }),
        async (message, bitIndex) => {
          const signature = await runPromise(signEd25519(keyPair.privateKey, message));
          expect(
            await verifyEd25519Signature({
              publicKeyBytes: keyPair.publicKey,
              signatureBytes: signature,
              protectedBytes: message,
            }),
          ).toBe(true);

          // Flip one bit in signature: must reject.
          const tamperedSig = new Uint8Array(signature);
          const sigByte = (bitIndex >>> 3) % tamperedSig.length;
          tamperedSig[sigByte] = tamperedSig[sigByte]! ^ (1 << (bitIndex & 7));
          expect(
            await verifyEd25519Signature({
              publicKeyBytes: keyPair.publicKey,
              signatureBytes: tamperedSig,
              protectedBytes: message,
            }),
          ).toBe(false);

          // Flip one bit in message: must reject.
          const tamperedMsg = new Uint8Array(message);
          const msgByte = (bitIndex >>> 3) % tamperedMsg.length;
          tamperedMsg[msgByte] = tamperedMsg[msgByte]! ^ (1 << (bitIndex & 7));
          expect(
            await verifyEd25519Signature({
              publicKeyBytes: keyPair.publicKey,
              signatureBytes: signature,
              protectedBytes: tamperedMsg,
            }),
          ).toBe(false);
        },
      ),
      { numRuns: 40, seed: 20261210 },
    );
  });
});

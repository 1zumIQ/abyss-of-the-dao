// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';

import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function signedMessage() {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const protectedBytes = new TextEncoder().encode('Workshop verification');
  return {
    publicKeyBytes: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    signatureBytes: new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, protectedBytes)),
    protectedBytes,
  };
}

const ED25519_ORDER = ed25519.Point.Fn.ORDER;
const ED25519_FIELD = ed25519.Point.Fp.ORDER;
const encodeLe = (value: bigint) => Uint8Array.from({ length: 32 }, (_, index) => Number((value >> BigInt(8 * index)) & 255n));
const decodeLe = (bytes: Uint8Array) => bytes.reduceRight((value, byte) => (value << 8n) | BigInt(byte), 0n);
const fromHex = (hex: string) => Uint8Array.from(Buffer.from(hex, 'hex'));

/** A signature whose R carries an order-8 component: only a cofactored equation accepts it. */
function mixedOrderCommitmentMessage() {
  const torsion = ed25519.Point.fromBytes(fromHex('c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'));
  const { scalar, pointBytes } = ed25519.utils.getExtendedPublicKey(new Uint8Array(32).fill(7));
  const protectedBytes = new TextEncoder().encode('Workshop verification');
  const nonce = 12345678901234567890n;
  const commitment = ed25519.Point.BASE.multiply(nonce).add(torsion).toBytes();
  const challenge = decodeLe(sha512(new Uint8Array([...commitment, ...pointBytes, ...protectedBytes]))) % ED25519_ORDER;
  const signatureBytes = new Uint8Array(64);
  signatureBytes.set(commitment);
  signatureBytes.set(encodeLe((nonce + challenge * scalar) % ED25519_ORDER), 32);
  return { publicKeyBytes: pointBytes, signatureBytes, protectedBytes };
}

async function ed25519Vectors() {
  const authentic = await signedMessage();
  const changedSignature = authentic.signatureBytes.slice();
  changedSignature[0] ^= 1;
  // RFC 8032 section 7.1, test 1.
  const rfc = {
    publicKeyBytes: fromHex('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'),
    signatureBytes: fromHex('e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b'),
    protectedBytes: new Uint8Array(),
  };
  const unreducedScalar = rfc.signatureBytes.slice();
  unreducedScalar.set(encodeLe(decodeLe(unreducedScalar.subarray(32)) + ED25519_ORDER), 32);
  const identitySignature = new Uint8Array(64);
  identitySignature.set(encodeLe(1n));
  const identityCommitment = rfc.signatureBytes.slice();
  identityCommitment.set(encodeLe(1n));
  const offCurveKey = rfc.publicKeyBytes.slice();
  offCurveKey[0] ^= 1;
  // Outcomes follow the Web Crypto Secure Curves algorithm, which rejects small-order points.
  // Some native engines (Node 24) still accept small-order keys; Node 26 rejects them.
  return [
    ['authentic', authentic, true],
    ['RFC 8032 test 1', rfc, true],
    ['changed signature', { ...authentic, signatureBytes: changedSignature }, false],
    ['empty key', { ...authentic, publicKeyBytes: new Uint8Array(0) }, false],
    ['unreduced S', { ...rfc, signatureBytes: unreducedScalar }, false],
    ['small-order key', { publicKeyBytes: encodeLe(1n), signatureBytes: identitySignature, protectedBytes: rfc.protectedBytes }, false, 'engine-dependent'],
    ['non-canonical key', { publicKeyBytes: encodeLe(ED25519_FIELD + 1n), signatureBytes: identitySignature, protectedBytes: rfc.protectedBytes }, false, 'engine-dependent'],
    ['small-order R', { ...rfc, signatureBytes: identityCommitment }, false],
    ['off-curve key', { ...rfc, publicKeyBytes: offCurveKey }, false],
    ['mixed-order R', mixedOrderCommitmentMessage(), false],
  ] as const;
}

const unsupportedRuntimes = {
  'without crypto': () => vi.stubGlobal('crypto', undefined),
  'without SubtleCrypto': () => vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) }),
  'with an unsupported importKey': () => vi.spyOn(crypto.subtle, 'importKey')
    .mockRejectedValue(new DOMException('Algorithm: Unrecognized name', 'NotSupportedError')),
  'with an unsupported verify': () => vi.spyOn(crypto.subtle, 'verify')
    .mockRejectedValue(new DOMException('private engine detail', 'NotSupportedError')),
} as const;

describe('Ed25519 verification', () => {
  it('verifies Ed25519 vectors with native WebCrypto', async () => {
    for (const [label, input, valid, native] of await ed25519Vectors()) {
      if (native === 'engine-dependent') continue;
      expect(await verifyEd25519Signature(input), label).toBe(valid);
    }
  });

  it.each(Object.keys(unsupportedRuntimes) as (keyof typeof unsupportedRuntimes)[])(
    'verifies the same Ed25519 vectors %s',
    async (runtime) => {
      const vectors = await ed25519Vectors();
      unsupportedRuntimes[runtime]();
      for (const [label, input, valid] of vectors) {
        expect(await verifyEd25519Signature(input), label).toBe(valid);
      }
    },
  );

  it.each([
    ['without SubtleCrypto', 'CRYPTO_UNAVAILABLE', 'import-key'],
    ['with an unsupported importKey', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'import-key'],
    ['with an unsupported verify', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'verify'],
  ] as const)('keeps the native classification when the fallback cannot load %s', async (runtime, reason, operation) => {
    const input = await signedMessage();
    vi.resetModules();
    const cause = new Error('chunk unavailable');
    vi.doMock('@noble/curves/ed25519.js', () => { throw cause; });
    try {
      const isolated = await import('@daoyuan/crypto/ed25519');
      unsupportedRuntimes[runtime]();
      await expect(isolated.verifyEd25519Signature(input)).rejects.toMatchObject({
        reason, algorithm: 'Ed25519', operation,
      });
    } finally {
      vi.doUnmock('@noble/curves/ed25519.js');
    }
  });

  it('keeps an invalid imported key distinct from a crypto execution fault', async () => {
    const input = await signedMessage();
    vi.spyOn(crypto.subtle, 'importKey').mockRejectedValueOnce(new DOMException('invalid key', 'DataError'));
    expect(await verifyEd25519Signature(input)).toBe(false);
    const cause = new DOMException('private device error', 'OperationError');
    vi.spyOn(crypto.subtle, 'verify').mockRejectedValueOnce(cause);
    await expect(verifyEd25519Signature(input)).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'Ed25519', operation: 'verify', cause,
    });
  });
});

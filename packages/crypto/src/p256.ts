import { CryptoOperationError, operationFailure, type CryptoOperation } from '@daoyuan/crypto/errors';
import { nativeBufferInput, nativeSubtle, type NativeSubtleMethod } from '@daoyuan/crypto/native';

// Native only: a P-256 private key is held as a nonextractable CryptoKey, which no JavaScript
// implementation can reproduce, so these operations have no fallback.
const KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNATURE_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' } as const;

function requireSubtle(method: NativeSubtleMethod, operation: CryptoOperation): SubtleCrypto {
  const subtle = nativeSubtle(method);
  if (!subtle) throw new CryptoOperationError('CRYPTO_UNAVAILABLE', 'P-256', operation);
  return subtle;
}

/** The exported public JWK is untrusted until its owner has decoded it. */
export async function generateNonextractableP256KeyPair(): Promise<Readonly<{
  privateKey: CryptoKey;
  publicJwk: unknown;
}>> {
  let operation: CryptoOperation = 'generate-key';
  try {
    const generated = await requireSubtle('generateKey', operation).generateKey(
      KEY_ALGORITHM, false, ['sign', 'verify'],
    );
    if (generated.privateKey.extractable) {
      throw new CryptoOperationError('CRYPTO_OPERATION_FAILED', 'P-256', operation);
    }
    operation = 'export-key';
    return {
      privateKey: generated.privateKey,
      publicJwk: await requireSubtle('exportKey', operation).exportKey('jwk', generated.publicKey),
    };
  } catch (error) {
    throw operationFailure(error, 'P-256', operation);
  }
}

/** Returns the fixed-width r || s form, the encoding that JOSE ES256 signs with. */
export async function signP256(privateKey: CryptoKey, bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await requireSubtle('sign', 'sign').sign(
      SIGNATURE_ALGORITHM, privateKey, nativeBufferInput(bytes),
    ));
  } catch (error) {
    throw operationFailure(error, 'P-256', 'sign');
  }
}

export async function verifyP256(
  publicJwk: JsonWebKey,
  signature: Uint8Array,
  bytes: Uint8Array,
): Promise<boolean> {
  let operation: CryptoOperation = 'import-key';
  try {
    const publicKey = await requireSubtle('importKey', operation).importKey(
      'jwk', publicJwk, KEY_ALGORITHM, false, ['verify'],
    );
    operation = 'verify';
    return await requireSubtle('verify', operation).verify(
      SIGNATURE_ALGORITHM,
      publicKey,
      nativeBufferInput(signature),
      nativeBufferInput(bytes),
    );
  } catch (error) {
    throw operationFailure(error, 'P-256', operation);
  }
}

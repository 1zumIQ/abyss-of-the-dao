import { sha256 } from '@noble/hashes/sha2.js';

import { operationFailure } from '@daoyuan/crypto/errors';
import { nativeSubtle } from '@daoyuan/crypto/native';

export async function digestSha256(bytes: Uint8Array): Promise<ArrayBuffer> {
  try {
    // HTTP Tavern retains secure randomness but does not expose SubtleCrypto.
    // An available native implementation must still report execution failures.
    const subtle = nativeSubtle('digest');
    if (!subtle) return sha256(bytes).buffer;
    return await subtle.digest('SHA-256', Uint8Array.from(bytes).buffer);
  } catch (error) {
    throw operationFailure(error, 'SHA-256', 'digest');
  }
}

export async function digestSha256Hex(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await digestSha256(bytes)), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

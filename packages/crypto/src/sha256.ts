import { sha256 } from '@noble/hashes/sha2.js';

import { operationFailure } from '@daoyuan/crypto/errors';
import { nativeBufferInput, nativeSubtle } from '@daoyuan/crypto/native';

const HEX_BYTES = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'));

export async function digestSha256(bytes: Uint8Array): Promise<ArrayBuffer> {
  try {
    // HTTP Tavern retains secure randomness but does not expose SubtleCrypto.
    // An available native implementation must still report execution failures.
    const subtle = nativeSubtle('digest');
    if (!subtle) return sha256(bytes).buffer;
    return await subtle.digest('SHA-256', nativeBufferInput(bytes));
  } catch (error) {
    throw operationFailure(error, 'SHA-256', 'digest');
  }
}

function hexOf(buffer: ArrayBuffer): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(buffer).toString('hex');
  const digest = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < digest.length; i++) hex += HEX_BYTES[digest[i]];
  return hex;
}

export async function digestSha256Hex(bytes: Uint8Array): Promise<string> {
  return hexOf(await digestSha256(bytes));
}

/** A synchronous native cache guard cannot yield between checking and submitting a write. */
export function digestSha256HexSync(bytes: Uint8Array): string {
  return hexOf(sha256(bytes).buffer);
}

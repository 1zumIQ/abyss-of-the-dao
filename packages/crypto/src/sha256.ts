import { sha256 } from '@noble/hashes/sha2.js';

import { operationFailure } from '@daoyuan/crypto/errors';
import { nativeSubtle } from '@daoyuan/crypto/native';

// `lib: ES2022` declares neither property, so both are read structurally.
type BufferState = Readonly<{ resizable?: unknown; detached?: unknown }>;

/**
 * WebCrypto copies its input when `digest` is called, so a view over an ordinary
 * ArrayBuffer goes in as is. Large callers, such as publication image hashing,
 * then hold one copy of their bytes instead of two. Shared and resizable
 * buffers, which WebIDL BufferSource rejects, and buffers from another realm
 * are copied first. A detached buffer takes the copy too, so it fails instead
 * of hashing as empty bytes.
 */
function nativeDigestInput(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const { buffer } = bytes;
  if (!(buffer instanceof ArrayBuffer)) return Uint8Array.from(bytes);
  const { resizable, detached } = buffer as BufferState;
  return resizable !== true && detached !== true
    ? bytes as Uint8Array<ArrayBuffer>
    : Uint8Array.from(bytes);
}

export async function digestSha256(bytes: Uint8Array): Promise<ArrayBuffer> {
  try {
    // HTTP Tavern retains secure randomness but does not expose SubtleCrypto.
    // An available native implementation must still report execution failures.
    const subtle = nativeSubtle('digest');
    if (!subtle) return sha256(bytes).buffer;
    return await subtle.digest('SHA-256', nativeDigestInput(bytes));
  } catch (error) {
    throw operationFailure(error, 'SHA-256', 'digest');
  }
}

export async function digestSha256Hex(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await digestSha256(bytes)), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

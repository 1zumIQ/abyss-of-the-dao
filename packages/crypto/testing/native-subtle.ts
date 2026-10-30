/**
 * The recorded test boundary for reaching native SubtleCrypto without this package's selection:
 * independent signers and digests that feed verifiers under test, and native fault injection.
 */
export function nativeSubtleForTest(): SubtleCrypto {
  return globalThis.crypto.subtle;
}

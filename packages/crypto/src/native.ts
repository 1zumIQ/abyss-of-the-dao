export type NativeSubtleMethod =
  | 'digest'
  | 'exportKey'
  | 'generateKey'
  | 'importKey'
  | 'sign'
  | 'verify';
export type NativeRandomMethod = 'getRandomValues' | 'randomUUID';

type CryptoScope = Readonly<{ crypto?: Crypto }>;

/** The method's native owner, or undefined when this runtime does not expose it. */
export function nativeSubtle(method: NativeSubtleMethod): SubtleCrypto | undefined {
  const subtle = (globalThis as CryptoScope).crypto?.subtle;
  return typeof subtle?.[method] === 'function' ? subtle : undefined;
}

/** Reports the runtime's own SubtleCrypto; an available fallback never makes this true. */
export function hasNativeSubtleCrypto(scope: CryptoScope = globalThis): boolean {
  return scope.crypto?.subtle !== undefined;
}

/** For capabilities with no fallback, such as nonextractable keys and their surrounding flows. */
export function supportsNativeCrypto(required: Readonly<{
  subtle: readonly NativeSubtleMethod[];
  random?: readonly NativeRandomMethod[];
}>): boolean {
  const crypto = (globalThis as CryptoScope).crypto;
  return required.subtle.every((method) => nativeSubtle(method) !== undefined)
    && (required.random ?? []).every((method) => typeof crypto?.[method] === 'function');
}

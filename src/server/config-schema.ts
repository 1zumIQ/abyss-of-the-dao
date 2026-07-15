export type RuntimeEnvironment = 'production' | 'preview' | 'development';

export type ConfigSchemaResult<TConfig, TVariable extends string> = Readonly<{
  config: TConfig | null;
  invalidVariables: readonly TVariable[];
}>;

export function parseRuntimeEnvironment(value: string | undefined): RuntimeEnvironment | null {
  return value === 'production' || value === 'preview' || value === 'development'
    ? value
    : null;
}

export function decodeCanonicalBase64Secret(
  value: string | undefined,
  options: Readonly<{ minimumBytes: number; exactBytes?: number }>,
): Uint8Array | null {
  if (!value || value.trim() !== value || value.length % 4 !== 0) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    return null;
  }
  const decoded = Buffer.from(value, 'base64');
  if (
    decoded.length < options.minimumBytes
    || (options.exactBytes !== undefined && decoded.length !== options.exactBytes)
    || decoded.toString('base64') !== value
  ) return null;
  return decoded;
}

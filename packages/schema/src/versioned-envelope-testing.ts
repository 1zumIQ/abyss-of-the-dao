/**
 * Test-only reader for frozen-byte compatibility fixtures
 * (schema-evolution.md §7.2). Fixtures pass a fixed JSON string captured from
 * a shipped writer, so the string parameter keeps live-schema-built values out
 * of the fixture by construction and gives the schema-frozen-fixtures gate a
 * stable import marker for "this codec has frozen-byte coverage".
 */
export function decodeFrozenBytes<Decoded>(
  decoder: { decode(value: unknown): Decoded },
  frozenJson: string,
): Decoded {
  return decoder.decode(JSON.parse(frozenJson) as unknown);
}

export function safeDecodeFrozenBytes<Decoded>(
  codec: {
    safeDecode(value: unknown):
      | { success: true; data: Decoded }
      | { success: false; error: unknown };
  },
  frozenJson: string,
): { success: true; data: Decoded } | { success: false; error: unknown } {
  return codec.safeDecode(JSON.parse(frozenJson) as unknown);
}

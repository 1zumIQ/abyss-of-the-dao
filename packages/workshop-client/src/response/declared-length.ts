/**
 * Whether a response's `Content-Length` counts the bytes its reader sees. An
 * encoded body declares its compressed length, and a cross-origin response
 * does not reveal its encoding, so there only a length equal to the expected
 * one is evidence. This module imports nothing: the preview Worker reads
 * Registry bytes without loading Effect.
 */
export function declaredLengthApplies(
  response: Response,
  declaredBytes: number,
  expectedBytes: number | undefined,
): boolean {
  if (declaredBytes === expectedBytes) return true;
  const encoding = response.headers.get('content-encoding')?.trim().toLowerCase() ?? '';
  return response.type !== 'cors' && (encoding === '' || encoding === 'identity');
}

import 'server-only';

import { notFoundResponse } from './boundary-response';

const STATIC_ASSET_PREFIXES = [
  '/_next/static',
  '/_daoyuan',
] as const;

const PERCENT_ENCODED_BYTE = /%([\dA-Fa-f]{2})/gu;

function isUnreservedAscii(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5A)
    || (code >= 0x61 && code <= 0x7A)
    || (code >= 0x30 && code <= 0x39)
    || code === 0x2D
    || code === 0x2E
    || code === 0x5F
    || code === 0x7E
  );
}

function decodeUnreservedPathBytes(pathname: string): string {
  return pathname.replace(PERCENT_ENCODED_BYTE, (encoded, hexadecimal: string) => {
    const code = Number.parseInt(hexadecimal, 16);
    return isUnreservedAscii(code) ? String.fromCharCode(code) : encoded;
  });
}

/**
 * Keep missing framework and Wiki-owned internal assets from reaching the
 * framework. A direct request under either namespace that reaches this
 * boundary is an asset miss or a private implementation path; the framework
 * would otherwise answer it with the HTML app shell at HTTP 200.
 */
export function rejectMissingStaticAssetRequest(request: Request): Response | null {
  const pathname = decodeUnreservedPathBytes(new URL(request.url).pathname);
  if (!STATIC_ASSET_PREFIXES.some((prefix) => (
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  ))) {
    return null;
  }
  return notFoundResponse();
}

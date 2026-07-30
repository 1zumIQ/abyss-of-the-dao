import 'server-only';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

export function handleWikiProviderZoneRequest(
  _request: NextRequest,
): NextResponse {
  return NextResponse.next();
}

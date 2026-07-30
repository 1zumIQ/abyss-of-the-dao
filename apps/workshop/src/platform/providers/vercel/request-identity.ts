import 'server-only';

export function readWorkshopProviderRequestId(request: Request): string | null {
  return request.headers.get('x-vercel-id');
}

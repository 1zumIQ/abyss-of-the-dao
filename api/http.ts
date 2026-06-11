export function getRequestUrl(request: Request): URL {
  return new URL(request.url);
}

export function getRequestOrigin(request: Request): string {
  const requestUrl = getRequestUrl(request);
  const host = firstHeaderValue(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? requestUrl.host;

  if (host === 'vercel.com' || host === 'www.vercel.com') {
    const vercelUrl = process.env.VERCEL_ENV === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
      : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercelUrl) {
      return `https://${vercelUrl}`;
    }
  }

  const protocol = firstHeaderValue(request.headers.get('x-forwarded-proto')) ?? requestUrl.protocol.replace(/:$/, '');

  return `${protocol}://${host}`;
}

export function getQueryParam(request: Request, name: string): string | undefined {
  return getRequestUrl(request).searchParams.get(name) || undefined;
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}

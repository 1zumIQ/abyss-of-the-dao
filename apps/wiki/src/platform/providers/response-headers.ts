import 'server-only';

export function wikiResponseHeaders(headers?: HeadersInit): Headers {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('X-Daoyuan-Zone', 'wiki');
  return responseHeaders;
}

// Only the framework boundary is replaced. The test bundles the production
// gateway, image entrypoint, request validation, and image transformation.
const frameworkHandler = {
  fetch(request: Request): Response {
    return Response.json({
      url: request.url,
      method: request.method,
      cookie: request.headers.get('Cookie'),
      authorization: request.headers.get('Authorization'),
      condition: request.headers.get('If-None-Match'),
    }, {
      status: 202,
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie': 'fixture-session=renewed; Secure; HttpOnly',
      },
    });
  },
};

export default frameworkHandler;

export async function dispatchWeeklyCronRevalidation(): Promise<never> {
  throw new Error('Image worker tests must not dispatch scheduled work');
}

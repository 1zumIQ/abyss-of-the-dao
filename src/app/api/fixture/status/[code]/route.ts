const FIXTURE_HARD_STATUS_CODES = new Set([403, 503]);

type FixtureStatusParams = {
  code: string;
};

/**
 * Local fixture endpoints that return raw hard HTTP failures.
 * Used by public/scripts/fixture.html modal buttons to exercise iframe
 * states that never complete the embed ready handshake.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<FixtureStatusParams> },
) {
  const { code: rawCode } = await params;
  const status = Number.parseInt(rawCode, 10);

  if (!Number.isInteger(status) || !FIXTURE_HARD_STATUS_CODES.has(status)) {
    return new Response('Unknown fixture status code.', {
      status: 404,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return new Response(`Fixture hard failure ${status}.`, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

import 'server-only';

type WorkshopReviewGetHandler<Arguments extends readonly unknown[]> = (
  request: Request,
  ...arguments_: Arguments
) => Promise<Response>;

/**
 * Run HEAD through the exact GET authorization and visibility path, then
 * suppress every response body while preserving its status and headers.
 */
export function createWorkshopReviewHeadHandler<
  Arguments extends readonly unknown[],
>(
  get: WorkshopReviewGetHandler<Arguments>,
): WorkshopReviewGetHandler<Arguments> {
  return async (request, ...arguments_) => {
    const getResponse = await get(
      new Request(request, { method: 'GET' }),
      ...arguments_,
    );

    return new Response(null, {
      status: getResponse.status,
      statusText: getResponse.statusText,
      headers: getResponse.headers,
    });
  };
}

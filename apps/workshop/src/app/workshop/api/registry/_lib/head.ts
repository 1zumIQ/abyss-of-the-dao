import 'server-only';

type WorkshopRegistryGetHandler<Arguments extends readonly unknown[]> = (
  request: Request,
  ...arguments_: Arguments
) => Promise<Response>;

/**
 * Project a Registry GET handler to HEAD without bypassing its normal
 * visibility, validation, or service path.
 */
export function createWorkshopRegistryHeadHandler<
  Arguments extends readonly unknown[],
>(
  get: WorkshopRegistryGetHandler<Arguments>,
): WorkshopRegistryGetHandler<Arguments> {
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

import 'server-only';

const OAUTH_CALLBACK_PARAMETER_NAMES = new Set([
  'code',
  'state',
  'error',
  'error_description',
  'error_uri',
]);

export function isOAuthCallbackQueryValid(
  params: URLSearchParams,
  expectedCallbackQuery: URLSearchParams,
): boolean {
  return ![...new Set(params.keys())].some((key) => {
    if (OAUTH_CALLBACK_PARAMETER_NAMES.has(key)) return false;
    const values = params.getAll(key);
    return values.length !== 1 || expectedCallbackQuery.get(key) !== values[0];
  });
}

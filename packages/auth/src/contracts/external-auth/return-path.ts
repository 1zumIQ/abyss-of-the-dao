import * as z from 'zod';

export function isWorkshopPath(pathname: string): boolean {
  return pathname === '/workshop' || pathname.startsWith('/workshop/');
}

const EXTERNAL_AUTH_RETURN_TO_BASE = 'https://daoyuan.invalid';

export const externalAuthEmbedReturnToSchema = z.string()
  .min(1)
  .max(2_048)
  .refine((value) => {
    if (
      !value.startsWith('/')
      || value.startsWith('//')
      || value.includes('\\')
    ) return false;
    try {
      const url = new URL(value, EXTERNAL_AUTH_RETURN_TO_BASE);
      return (url.pathname.startsWith('/embed/') || isWorkshopPath(url.pathname))
        && url.origin === EXTERNAL_AUTH_RETURN_TO_BASE
        && `${url.pathname}${url.search}${url.hash}` === value;
    } catch {
      return false;
    }
  }, { message: 'Expected a canonical external-auth return path' });

export function isExternalAuthEmbedReturnTo(value: unknown): value is string {
  return externalAuthEmbedReturnToSchema.safeParse(value).success;
}

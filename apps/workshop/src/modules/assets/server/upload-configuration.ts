import 'server-only';

import { z } from 'zod';

import {
  WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH,
  workshopImageUploadCallbackUrlSchema,
} from './upload-operations';

const PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;
const publicSiteOriginSchema = z.string().trim().min(1).max(2_048).url();
const configurationErrorIdentities = new WeakSet<object>();

export class WorkshopImageUploadConfigurationError extends Error {
  readonly code = 'WORKSHOP_IMAGE_UPLOAD_CONFIGURATION_INVALID';

  constructor(readonly variableName: typeof PUBLIC_SITE_ORIGIN_VARIABLE) {
    super('Workshop image asset runtime configuration is invalid');
    this.name = 'WorkshopImageUploadConfigurationError';
    configurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopImageUploadConfigurationError(
  error: unknown,
): error is WorkshopImageUploadConfigurationError {
  return typeof error === 'object'
    && error !== null
    && configurationErrorIdentities.has(error);
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '[::1]';
}

export function resolveWorkshopImageUploadCallbackUrl(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const parsed = publicSiteOriginSchema.safeParse(
    environment[PUBLIC_SITE_ORIGIN_VARIABLE],
  );
  if (!parsed.success) {
    throw new WorkshopImageUploadConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  const origin = new URL(parsed.data);
  if (
    origin.pathname !== '/'
    || origin.search !== ''
    || origin.hash !== ''
    || origin.username !== ''
    || origin.password !== ''
    || (
      origin.protocol !== 'https:'
      && !(origin.protocol === 'http:' && isLoopback(origin.hostname))
    )
  ) {
    throw new WorkshopImageUploadConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  const callbackUrl = `${origin.origin}${WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH}`;
  const callback = workshopImageUploadCallbackUrlSchema.safeParse(callbackUrl);
  if (!callback.success) {
    throw new WorkshopImageUploadConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  return callback.data;
}

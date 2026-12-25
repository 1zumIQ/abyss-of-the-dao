import { httpsOriginSchema, targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';

/** The variables every Wiki deployment build compiles, hosted or from an operator's file. */
export const wikiBuildVariables = {
  DAOYUAN_ENVIRONMENT: targetSchema,
  DAOYUAN_ASSET_ORIGIN: httpsOriginSchema,
  DAOYUAN_ENABLE_AGENT_FRIENDLY: z.literal('true'),
  NEXT_PUBLIC_SITE_URL: httpsOriginSchema,
  NEXT_PUBLIC_CANONICAL_ORIGIN: httpsOriginSchema,
  NEXT_PUBLIC_LEGACY_ORIGINS: z.literal(''),
  APPLAUSE_ALLOWED_ORIGINS: z.literal(''),
};

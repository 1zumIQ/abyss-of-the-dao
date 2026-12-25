import { normalizeShareRequest, type WorkshopShare } from '@daoyuan/sharing/domain';
import * as z from 'zod';

/** The share creation API of the Workshop's own pages, for the browser that calls it and the route that answers. */
export const WORKSHOP_SHARES_API_PATH = '/workshop/api/shares';

/** A share of a package or release; the Wiki creates the shares of its own subjects. */
const workshopShareSchema = z.unknown().transform((value, context): WorkshopShare => {
  const share = normalizeShareRequest(value);
  if (share?.kind === 'package' || share?.kind === 'release') return share;
  context.addIssue('A share of a Workshop package or release is required');
  return z.NEVER;
});

export const createWorkshopShareRequestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: workshopShareSchema,
});

export const createWorkshopShareResponseSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({ url: z.url() }),
});

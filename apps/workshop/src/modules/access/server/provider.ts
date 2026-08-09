import 'server-only';

import { z } from 'zod';

export const workshopProductionAccessRecordSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    allowed: z.boolean(),
  }),
});

export type WorkshopAccessFlagProvider = Readonly<{
  evaluate(
    verifiedDiscordId: string,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean>;
}>;

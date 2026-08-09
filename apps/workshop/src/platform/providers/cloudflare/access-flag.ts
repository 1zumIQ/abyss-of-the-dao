import 'server-only';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@/modules/access/server/provider';

type WorkshopFlagshipBinding = Readonly<{
  getBooleanDetails(
    flagKey: string,
    defaultValue: boolean,
    context?: Readonly<Record<string, string | number | boolean>>,
  ): Promise<Readonly<{
    value: boolean;
    errorCode?: string;
  }>>;
}>;

export async function evaluateWorkshopAccessFlag(
  flags: WorkshopFlagshipBinding,
  verifiedDiscordId: string,
): Promise<boolean> {
  const details = await flags.getBooleanDetails(
    WORKSHOP_ACCESS_FLAG_KEY,
    false,
    { userId: verifiedDiscordId },
  );
  if (details.errorCode !== undefined) {
    throw new Error(
      `Cloudflare Flagship evaluation failed: ${details.errorCode}`,
    );
  }
  return details.value;
}

import 'server-only';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@daoyuan/workshop-governance/access/server';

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
  flags: WorkshopFlagshipBinding | undefined,
  verifiedDiscordId: string | undefined,
): Promise<boolean> {
  if (!flags) throw new Error('Cloudflare Flagship binding is unavailable');
  const details = await flags.getBooleanDetails(
    WORKSHOP_ACCESS_FLAG_KEY,
    false,
    verifiedDiscordId === undefined ? undefined : { userId: verifiedDiscordId },
  );
  if (details.errorCode !== undefined) {
    throw new Error('Cloudflare Flagship evaluation failed');
  }
  return details.value;
}

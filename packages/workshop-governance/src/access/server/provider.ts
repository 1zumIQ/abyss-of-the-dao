import 'server-only';

export const WORKSHOP_ACCESS_FLAG_KEY = 'workshop-production-access';

export type WorkshopAccessFlagProvider = Readonly<{
  evaluate(
    verifiedDiscordId: string | undefined,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean>;
}>;

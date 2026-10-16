import 'server-only';

import { createVercelAdapter } from '@flags-sdk/vercel';
import { flag, type Flag } from 'flags/next';

import {
  WORKSHOP_ACCESS_FLAG_KEY,
  type WorkshopAccessFlagProvider,
} from '@/modules/access/server/provider';

export const WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY =
  WORKSHOP_ACCESS_FLAG_KEY;

export type WorkshopAccessEntities = Readonly<{
  user?: Readonly<{
    id: string;
  }>;
}>;

type WorkshopAccessFlag = Flag<boolean, WorkshopAccessEntities>;

let configuredFlag:
  | Readonly<{ sdkKey: string; value: WorkshopAccessFlag }>
  | undefined;

function createWorkshopAccessFlag(sdkKey: string): WorkshopAccessFlag {
  return flag<boolean, WorkshopAccessEntities>({
    key: WORKSHOP_ACCESS_FLAG_KEY,
    description: 'Allow a verified Discord account into Workshop preview and production',
    options: [
      { value: false, label: 'Blocked' },
      { value: true, label: 'Allowed' },
    ],
    adapter: createVercelAdapter(sdkKey)(),
  });
}

function getWorkshopAccessFlag(sdkKey: string): WorkshopAccessFlag {
  if (configuredFlag?.sdkKey !== sdkKey) {
    configuredFlag = Object.freeze({
      sdkKey,
      value: createWorkshopAccessFlag(sdkKey),
    });
  }
  return configuredFlag.value;
}

function sanitizedEvaluationRequest(): Request {
  return new Request('https://workshop.daoyuan.invalid/workshop', {
    method: 'GET',
  });
}

export async function evaluateWorkshopAccessFlag(
  verifiedDiscordId: string | undefined,
  sdkKey: string,
): Promise<boolean> {
  return getWorkshopAccessFlag(sdkKey).run({
    identify: verifiedDiscordId === undefined ? {} : Object.freeze({
      user: Object.freeze({ id: verifiedDiscordId }),
    }),
    request: sanitizedEvaluationRequest(),
  });
}

function flagsSdkKey(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  const value = environment.FLAGS;
  return typeof value === 'string'
    && value.length > 0
    && value === value.trim()
    ? value
    : null;
}

export const workshopAccessFlagProvider:
WorkshopAccessFlagProvider = Object.freeze({
  async evaluate(verifiedDiscordId, environment) {
    const sdkKey = flagsSdkKey(environment);
    if (!sdkKey) {
      throw new Error('Vercel Flags is not configured');
    }
    return evaluateWorkshopAccessFlag(
      verifiedDiscordId,
      sdkKey,
    );
  },
});

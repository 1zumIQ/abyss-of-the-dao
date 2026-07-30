import 'server-only';

import { createVercelAdapter } from '@flags-sdk/vercel';
import { flag, type Flag } from 'flags/next';

import type {
  WorkshopProductionAccessProvider,
} from '@/modules/access/server/provider';

export const WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY =
  'workshop-production-access';

export type WorkshopAccessEntities = Readonly<{
  user: Readonly<{
    id: string;
  }>;
}>;

type WorkshopAccessFlag = Flag<boolean, WorkshopAccessEntities>;

let configuredFlag:
  | Readonly<{ sdkKey: string; value: WorkshopAccessFlag }>
  | undefined;

function createWorkshopAccessFlag(sdkKey: string): WorkshopAccessFlag {
  return flag<boolean, WorkshopAccessEntities>({
    key: WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY,
    description: 'Allow a verified Discord account into the Workshop Production beta',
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

export async function evaluateWorkshopProductionAccessFlag(
  verifiedDiscordSubject: string,
  sdkKey: string,
): Promise<boolean> {
  return getWorkshopAccessFlag(sdkKey).run({
    identify: Object.freeze({
      user: Object.freeze({ id: verifiedDiscordSubject }),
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

export const workshopProductionAccessProvider:
WorkshopProductionAccessProvider = Object.freeze({
  isConfigured(environment) {
    return flagsSdkKey(environment) !== null;
  },

  async evaluate(verifiedDiscordSubject, environment) {
    const sdkKey = flagsSdkKey(environment);
    if (!sdkKey) {
      throw new Error('Vercel Flags is not configured');
    }
    return evaluateWorkshopProductionAccessFlag(
      verifiedDiscordSubject,
      sdkKey,
    );
  },
});
